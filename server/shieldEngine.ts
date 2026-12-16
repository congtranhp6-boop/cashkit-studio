import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import JSZip from 'jszip';
import { asString } from './security.ts';

export type ShieldCategory = 'bom_hang' | 'trao_hang' | 'hoan_hang_rac' | 'boom_ao';
export type ShieldSeverity = 'medium' | 'high' | 'critical';
export type ShieldRiskLevel = 'low' | 'medium' | 'high';

export const CATEGORY_LABELS: Record<ShieldCategory, string> = {
  bom_hang: 'Bom hàng / Từ chối nhận COD',
  trao_hang: 'Tráo hàng / Đổi đồ cũ trả lại',
  hoan_hang_rac: 'Hoàn hàng rỗng / Khiếu nại gian lận',
  boom_ao: 'Nick ảo đặt phá đơn',
};

export const TELEGRAM_TOKEN_RE = /^\d{6,14}:[A-Za-z0-9_-]{30,60}$/;
export const TELEGRAM_CHAT_RE = /^-?\d{5,16}$/;

// Bounded in-process real-time SSE pub/sub hub (max 5 live streams per userId)
type ShieldAlertListener = (alert: Record<string, unknown>) => void;
const shieldSubscribers = new Map<number, Set<ShieldAlertListener>>();
const MAX_SSE_PER_USER = 5;

export function subscribeShieldAlerts(
  userId: number,
  listener: ShieldAlertListener
): () => void {
  let set = shieldSubscribers.get(userId);
  if (!set) {
    set = new Set();
    shieldSubscribers.set(userId, set);
  }
  if (set.size >= MAX_SSE_PER_USER) {
    const oldest = set.values().next().value;
    if (oldest) set.delete(oldest);
  }
  set.add(listener);
  return () => {
    const current = shieldSubscribers.get(userId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) shieldSubscribers.delete(userId);
  };
}

export function publishShieldAlert(userId: number, alert: Record<string, unknown>): void {
  const set = shieldSubscribers.get(userId);
  if (!set || set.size === 0) return;
  for (const listener of set) {
    try {
      listener(alert);
    } catch {
      // ignore closed stream listener
    }
  }
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function deriveAesKey(masterKey: string): Buffer {
  return crypto.createHash('sha256').update(`cashkit-shield-aes:${masterKey}`).digest();
}

export function encryptSecret(plain: string, masterKey: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveAesKey(masterKey), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(packed: string, masterKey: string): string {
  if (!packed) return '';
  const parts = packed.split(':');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const data = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveAesKey(masterKey), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function normalizeShopeeUsername(raw: unknown): string {
  return asString(raw, 60)
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 40);
}

export function normalizeViSlug(raw: unknown, maxLen = 80): string {
  return asString(raw, 160)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);
}

export interface ParsedShopeePhone {
  full: string;
  masked: string;
  tail2: string;
  tail4: string;
  isMaskedInput: boolean;
}

export function parseShopeePhone(raw: unknown): ParsedShopeePhone {
  const clean = asString(raw, 40);
  if (!clean) {
    return { full: '', masked: '', tail2: '', tail4: '', isMaskedInput: false };
  }

  // Shopee masked phone patterns: ******78, 09******78, *******5678
  const maskedMatch = clean.match(/\*+\s*(\d{2,4})$/);
  if (maskedMatch) {
    const tail = maskedMatch[1];
    const tail2 = tail.slice(-2);
    const tail4 = tail.length === 4 ? tail : '';
    return {
      full: '',
      masked: `******${tail}`,
      tail2,
      tail4,
      isMaskedInput: true,
    };
  }

  let digits = clean.replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 10 && digits.length <= 12) {
    digits = `0${digits.slice(2)}`;
  }
  if (digits.length >= 8 && digits.length <= 13) {
    const masked = `${digits.slice(0, 3)}***${digits.slice(-3)}`;
    return {
      full: digits,
      masked,
      tail2: digits.slice(-2),
      tail4: digits.slice(-4),
      isMaskedInput: false,
    };
  }

  return { full: '', masked: '', tail2: '', tail4: '', isMaskedInput: false };
}

export function hashPhoneForShield(fullPhone: string, masterKey: string): string {
  if (!fullPhone) return '';
  return sha256Hex(`ck_shield_phone:${masterKey}:${fullPhone}`).slice(0, 40);
}

export interface ShieldScanInput {
  orderSn?: string;
  buyerUsername?: string;
  recipientName?: string;
  phone?: string;
  province?: string;
  address?: string;
  codAmountVnd?: number;
  rawNote?: string;
  source?: string;
}

export interface ShieldMatchedDetail {
  scope: 'own_shop' | 'community';
  matchType: 'phone_exact' | 'username_exact' | 'masked_tail_name';
  trusted: boolean;
  category: ShieldCategory;
  categoryLabel: string;
  phoneMasked: string;
  buyerUsername: string;
  evidenceNote: string;
  createdAt: number;
}

export interface ShieldScanResult {
  orderSn: string;
  buyerUsername: string;
  recipientName: string;
  phoneMasked: string;
  addressSnippet: string;
  codAmountVnd: number;
  riskScore: number;
  riskLevel: ShieldRiskLevel;
  reasons: string[];
  actions: string[];
  chatTemplate: string;
  matchedReports: number;
  matches: ShieldMatchedDetail[];
}

function parseCodAmount(chunk: string): number {
  const m = chunk.match(
    /(?:(?:cod|thu\s*hộ|tổng\s*tiền|giá\s*trị)\s*[:\-]?\s*₫?\s*(\d{1,3}(?:[.,]\d{3})+|\d{5,9}))|(?:(\d{1,3}(?:[.,]\d{3})+|\d{2,4}\s*k)\s*(?:đ|₫|vnd|vnđ))|(?:₫\s*(\d{1,3}(?:[.,]\d{3})+))/i
  );
  if (!m) return 0;
  const raw = (m[1] || m[2] || m[3] || '').toLowerCase().trim();
  if (!raw) return 0;
  if (raw.endsWith('k')) {
    return Math.max(0, Math.round(Number(raw.slice(0, -1).replace(/[^\d.]/g, '')) * 1000));
  }
  const digits = raw.replace(/[^\d]/g, '');
  const val = Number(digits);
  return Number.isFinite(val) && val <= 500_000_000 ? val : 0;
}

export function parseShopeeTextDump(rawText: string): ShieldScanInput[] {
  const cleaned = String(rawText || '').replace(/\r/g, '\n').trim();
  if (!cleaned) return [];

  // Split cleanly at the start of each line containing a Shopee Order SN (e.g. 261216ABCDEF12)
  const orderSnRe = /\b(2[4-9]\d{4}[A-Z0-9]{6,10})\b/g;
  const matches = [...cleaned.matchAll(orderSnRe)];

  const chunks: Array<{ orderSn: string; body: string }> = [];
  if (matches.length >= 2) {
    const lineStarts = matches.slice(0, 25).map((m) => {
      const idx = m.index ?? 0;
      const nl = cleaned.lastIndexOf('\n', idx);
      return nl === -1 ? 0 : nl + 1;
    });
    for (let i = 0; i < lineStarts.length; i++) {
      const start = lineStarts[i];
      const end = i + 1 < lineStarts.length ? lineStarts[i + 1] : cleaned.length;
      chunks.push({
        orderSn: matches[i][1].toUpperCase(),
        body: cleaned.slice(start, end).trim(),
      });
    }
  } else {
    const blocks = cleaned
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean)
      .slice(0, 25);
    for (const block of blocks) {
      const sn = block.match(/\b(2[4-9]\d{4}[A-Z0-9]{6,10})\b/)?.[1]?.toUpperCase() || '';
      chunks.push({ orderSn: sn, body: block });
    }
  }

  return chunks.map(({ orderSn, body }) => {
    const atUser =
      body.match(/@([a-zA-Z0-9._-]{3,40})/)?.[1] ||
      body.match(/(?:người\s*mua|buyer|khách|tài\s*khoản)\s*[:\-]\s*@?([a-zA-Z0-9._-]{3,40})/i)?.[1] ||
      '';

    const phoneMatch =
      body.match(/(\*{4,9}\d{2,4})/)?.[1] ||
      body.match(/(?:\+?84|0)[35789][\d\s.-]{7,11}/)?.[0] ||
      '';

    const nameMatch =
      body.match(/(?:người\s*nhận|họ\s*tên|tên\s*khách|nhận\s*hàng)\s*[:\-]\s*([^\n,|;]{2,60})/i)?.[1] ||
      '';

    const addrMatch =
      body.match(/(?:địa\s*chỉ|giao\s*đến|address)\s*[:\-]\s*([^\n]{4,180})/i)?.[1] || '';

    const provMatch =
      body.match(
        /(Hà Nội|TP\.?\s*HCM|Hồ Chí Minh|Đà Nẵng|Hải Phòng|Cần Thơ|Bình Dương|Đồng Nai|Nghệ An|Thanh Hóa|Bắc Ninh|Quảng Ninh|Hưng Yên|Khánh Hòa|Lâm Đồng|Thừa Thiên Huế|Long An|Bà Rịa|Vũng Tàu)/i
      )?.[1] || '';

    return {
      orderSn,
      buyerUsername: atUser,
      recipientName: nameMatch.trim(),
      phone: phoneMatch.trim(),
      province: provMatch.trim(),
      address: addrMatch.trim() || body.slice(0, 180),
      codAmountVnd: parseCodAmount(body),
      rawNote: body.slice(0, 400),
    };
  });
}

interface BlacklistDbRow {
  id: number;
  reporter_user_id: number;
  buyer_username: string;
  recipient_name: string;
  name_slug: string;
  phone_masked: string;
  phone_hash: string;
  phone_tail2: string;
  province_slug: string;
  category: ShieldCategory;
  severity: ShieldSeverity;
  evidence_note: string;
  share_community: number;
  trusted_vote: number;
  created_at: number;
}

export function evaluateShopeeOrderRisk(
  db: DatabaseSync,
  userId: number,
  masterKey: string,
  input: ShieldScanInput
): ShieldScanResult {
  const orderSn = asString(input.orderSn, 32).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const buyerUsername = normalizeShopeeUsername(input.buyerUsername);
  const recipientName = asString(input.recipientName, 80);
  const nameSlug = normalizeViSlug(recipientName, 80);
  const parsedPhone = parseShopeePhone(input.phone);
  const phoneHash = parsedPhone.full ? hashPhoneForShield(parsedPhone.full, masterKey) : '';
  const provinceSlug = normalizeViSlug(input.province || input.address || '', 60);
  const addressSnippet = asString(input.address, 200);
  const codAmountVnd = Math.max(0, Math.min(500_000_000, Math.round(Number(input.codAmountVnd) || 0)));
  const rawNote = asString(input.rawNote, 400);

  let riskScore = 0;
  const reasons: string[] = [];
  const matches: ShieldMatchedDetail[] = [];
  const seenRowIds = new Set<number>();

  const collectMatches = (
    rows: BlacklistDbRow[],
    matchType: 'phone_exact' | 'username_exact' | 'masked_tail_name'
  ) => {
    for (const r of rows) {
      if (seenRowIds.has(r.id)) continue;
      const isOwn = r.reporter_user_id === userId;
      const isCommunity = !isOwn && r.share_community === 1;
      if (!isOwn && !isCommunity) continue;
      seenRowIds.add(r.id);
      matches.push({
        scope: isOwn ? 'own_shop' : 'community',
        matchType,
        trusted: r.trusted_vote === 1,
        category: (r.category in CATEGORY_LABELS ? r.category : 'bom_hang') as ShieldCategory,
        categoryLabel: CATEGORY_LABELS[r.category] || CATEGORY_LABELS.bom_hang,
        phoneMasked: r.phone_masked || (r.phone_tail2 ? `******${r.phone_tail2}` : ''),
        buyerUsername: isOwn
          ? r.buyer_username
          : r.buyer_username
          ? `${r.buyer_username.slice(0, 3)}***${r.buyer_username.slice(-2)}`
          : '',
        evidenceNote: isOwn ? r.evidence_note : r.evidence_note.slice(0, 120),
        createdAt: r.created_at,
      });
    }
  };

  if (phoneHash) {
    const rows = db
      .prepare('SELECT * FROM shield_blacklist WHERE phone_hash = ? LIMIT 25')
      .all(phoneHash) as unknown as BlacklistDbRow[];
    collectMatches(rows, 'phone_exact');
  }

  if (buyerUsername && buyerUsername.length >= 3) {
    const rows = db
      .prepare('SELECT * FROM shield_blacklist WHERE buyer_username = ? LIMIT 25')
      .all(buyerUsername) as unknown as BlacklistDbRow[];
    collectMatches(rows, 'username_exact');
  }

  // Critical Shopee feature: match masked phone ******78 + normalized recipient name!
  if (parsedPhone.tail2 && nameSlug && nameSlug.length >= 4) {
    const rows = db
      .prepare(
        `SELECT * FROM shield_blacklist
         WHERE phone_tail2 = ? AND name_slug = ?
         LIMIT 20`
      )
      .all(parsedPhone.tail2, nameSlug) as unknown as BlacklistDbRow[];
    collectMatches(rows, 'masked_tail_name');
  }

  const ownMatches = matches.filter((m) => m.scope === 'own_shop');
  const communityExact = matches.filter(
    (m) => m.scope === 'community' && (m.matchType === 'phone_exact' || m.matchType === 'username_exact')
  );
  const communityFuzzy = matches.filter(
    (m) => m.scope === 'community' && m.matchType === 'masked_tail_name'
  );

  if (ownMatches.length > 0) {
    riskScore += 85;
    const cats = [...new Set(ownMatches.map((m) => m.categoryLabel))].join(', ');
    reasons.push(`🚨 TRÙNG DANH SÁCH ĐEN SHOP BẠN: ${cats}`);
  }

  if (communityExact.length >= 2) {
    riskScore += 80;
    const cats = [...new Set(communityExact.map((m) => m.categoryLabel))].join(', ');
    reasons.push(`🔴 ${communityExact.length} Shop cộng đồng đã báo cáo: ${cats}`);
  } else if (communityExact.length === 1) {
    const c = communityExact[0];
    if (c.trusted) {
      riskScore += c.category === 'trao_hang' || c.category === 'hoan_hang_rac' ? 75 : 65;
      reasons.push(`🔴 Cộng đồng Seller cảnh báo (${c.categoryLabel})`);
    } else {
      riskScore += 40;
      reasons.push(`🟡 1 Shop cộng đồng ghi nhận cảnh báo (${c.categoryLabel}) — nên xác nhận đơn trước khi gửi`);
    }
  }

  if (communityFuzzy.length > 0) {
    const hasTrustedFuzzy = communityFuzzy.some((m) => m.trusted) || communityFuzzy.length >= 2;
    riskScore += hasTrustedFuzzy ? 60 : 35;
    const tailStr = parsedPhone.tail2 ? `******${parsedPhone.tail2}` : 'ẩn';
    reasons.push(
      `🟠 Khớp họ tên người nhận + 2 số cuối SĐT ẩn Shopee (${tailStr}) với ${communityFuzzy.length} hồ sơ rủi ro`
    );
  }

  // Behavioral Fraud Heuristics (works even for brand-new burner accounts!)
  if (
    buyerUsername &&
    (/^[a-z]{1,4}\d{6,}$/i.test(buyerUsername) ||
      /^user\d{5,}$/i.test(buyerUsername) ||
      /\d{8,}/.test(buyerUsername))
  ) {
    riskScore += 20;
    reasons.push('⚠️ Tài khoản người mua dạng tự sinh / nick ảo mới lập ít lịch sử');
  }

  const combinedText = `${addressSnippet} ${rawNote}`;
  if (
    /(gọi điện ra|không số nhà|ko số nhà|cổng khu|ngã ba|ngã 3|nhờ nhận hộ|bỏ ở cổng|cây xăng|chợ đêm)/i.test(
      combinedText
    )
  ) {
    riskScore += 20;
    reasons.push('⚠️ Địa chỉ nhận hàng chung chung, thiếu số nhà cố định (rủi ro bom COD cao)');
  }

  if (codAmountVnd >= 1_500_000) {
    riskScore += 25;
    reasons.push(
      `⚠️ Đơn thu hộ COD giá trị rất cao (${codAmountVnd.toLocaleString('vi-VN')}đ) — dễ phát sinh rủi ro tráo/bom`
    );
  } else if (codAmountVnd >= 500_000) {
    riskScore += 15;
    reasons.push(
      `⚠️ Đơn thu hộ COD giá trị cao (${codAmountVnd.toLocaleString('vi-VN')}đ) — nên nhắn xác nhận trước khi đóng`
    );
  }

  if (/(trả hàng|hoàn tiền|tráo hàng|hàng rỗng|thiếu hàng|khiếu nại)/i.test(rawNote)) {
    riskScore += 35;
    reasons.push('🚨 Phát sinh thông báo Trả hàng / Hoàn tiền — kiểm tra & xuất ngay video đóng gói!');
  }

  if (provinceSlug && ownMatches.length === 0 && communityFuzzy.length > 0) {
    const provMatched = db
      .prepare(
        `SELECT 1 FROM shield_blacklist
         WHERE phone_tail2 = ? AND name_slug = ? AND province_slug != '' AND ? LIKE '%' || province_slug || '%'
         LIMIT 1`
      )
      .get(parsedPhone.tail2, nameSlug, provinceSlug);
    if (provMatched) {
      riskScore += 15;
      reasons.push('🔴 Trùng khớp thêm khu vực Tỉnh/Thành phố với hồ sơ cảnh báo');
    }
  }

  riskScore = Math.max(0, Math.min(100, riskScore));
  const riskLevel: ShieldRiskLevel = riskScore >= 70 ? 'high' : riskScore >= 35 ? 'medium' : 'low';

  if (reasons.length === 0) {
    reasons.push('✅ Chưa ghi nhận báo cáo bom hàng / tráo hàng trong hệ thống.');
  }

  const actions: string[] = [];
  if (riskLevel === 'high') {
    actions.push('BẮT BUỘC quay video đóng gói HD rõ mã vận đơn + 6 mặt hộp + cân nặng trước khi giao shipper.');
    actions.push('Dán tem niêm phong cảnh báo chống tráo hàng ngang nắp hộp.');
    actions.push('Nhắn tin trên Shopee Chat xác nhận lại địa chỉ & thời gian nhận hàng trước khi bấm Chuẩn bị hàng.');
  } else if (riskLevel === 'medium') {
    actions.push('Nhắn tin xác nhận đơn COD qua Shopee Chat (khách không phản hồi sau 6h cần lưu ý khi đóng gói).');
    actions.push('Quay clip 15 giây đóng gói rõ mã vận đơn để phòng tranh chấp hoàn hàng.');
  } else {
    actions.push('Đơn hàng ở mức an toàn — có thể xử lý đóng gói bình thường.');
  }

  const displayOrder = orderSn || 'đơn hàng mới';
  const chatTemplate =
    `Dạ shop chào anh/chị ạ ❤️ Shop đã nhận được ${displayOrder}` +
    (codAmountVnd > 0 ? ` (thu hộ COD ${codAmountVnd.toLocaleString('vi-VN')}đ)` : '') +
    `. Để tránh giao nhầm hoặc hoàn đơn đáng tiếc, anh/chị xác nhận giúp shop đúng sản phẩm & địa chỉ nhận hàng để shop đóng gói quay video gửi đi ngay trong hôm nay nhé ạ!`;

  return {
    orderSn,
    buyerUsername,
    recipientName,
    phoneMasked: parsedPhone.masked,
    addressSnippet,
    codAmountVnd,
    riskScore,
    riskLevel,
    reasons,
    actions,
    chatTemplate,
    matchedReports: matches.length,
    matches,
  };
}

export async function sendTelegramShieldAlert(
  botToken: string,
  chatId: string,
  payload: {
    shopName?: string;
    sourceLabel: string;
    result: ShieldScanResult;
  }
): Promise<{ sent: boolean; error?: string }> {
  if (!TELEGRAM_TOKEN_RE.test(botToken) || !TELEGRAM_CHAT_RE.test(chatId)) {
    return { sent: false, error: 'Bot Token hoặc Chat ID Telegram không đúng định dạng.' };
  }

  const icon =
    payload.result.riskLevel === 'high'
      ? '🚨🔴 CẢNH BÁO ĐỎ'
      : payload.result.riskLevel === 'medium'
      ? '⚠️🟡 CẢNH BÁO VÀNG'
      : '✅🟢 AN TOÀN';

  const lines = [
    `${icon} — CASHKIT SHOPEE SHIELD`,
    payload.shopName ? `🏪 Shop: ${payload.shopName}` : '',
    `📡 Nguồn: ${payload.sourceLabel}`,
    `🎯 Điểm rủi ro: ${payload.result.riskScore}/100`,
    payload.result.orderSn ? `📦 Mã đơn: ${payload.result.orderSn}` : '',
    payload.result.buyerUsername ? `👤 Người mua: @${payload.result.buyerUsername}` : '',
    payload.result.recipientName ? `🏷️ Người nhận: ${payload.result.recipientName}` : '',
    payload.result.phoneMasked ? `📞 SĐT: ${payload.result.phoneMasked}` : '',
    payload.result.codAmountVnd > 0
      ? `💵 COD: ${payload.result.codAmountVnd.toLocaleString('vi-VN')}đ`
      : '',
    '',
    '📋 Lý do cảnh báo:',
    ...payload.result.reasons.map((r) => `• ${r}`),
    '',
    '🛡️ Khuyến nghị xử lý:',
    ...payload.result.actions.slice(0, 2).map((a) => `👉 ${a}`),
  ].filter((l, idx, arr) => l !== '' || (idx > 0 && arr[idx - 1] !== ''));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: lines.join('\n').slice(0, 3800),
          disable_web_page_preview: true,
        }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!resp.ok) {
      return { sent: false, error: `Telegram trả mã lỗi HTTP ${resp.status}.` };
    }
    return { sent: true };
  } catch (err) {
    clearTimeout(timer);
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Không kết nối được tới Telegram.',
    };
  }
}

export async function buildBanhangShopeeExtensionZip(
  apiOrigin: string,
  shieldToken: string,
  shopName: string
): Promise<Buffer> {
  const cleanOrigin = apiOrigin.replace(/\/+$/, '');
  const zip = new JSZip();

  const manifest = {
    manifest_version: 3,
    name: 'CashKit Shopee Shield — Cảnh Báo Bom & Tráo Hàng Tự Động (Free)',
    version: '1.1.0',
    description:
      'Tự động quét đơn mới trên banhang.shopee.vn, đọc giọng nói cảnh báo tiếng Việt & bật thông báo máy tính khi có đơn bom/tráo hàng.',
    permissions: ['storage', 'notifications'],
    host_permissions: ['https://banhang.shopee.vn/*', `${cleanOrigin}/*`],
    background: {
      service_worker: 'background.js',
    },
    action: {
      default_popup: 'popup.html',
      default_title: 'CashKit Shopee Shield',
    },
    content_scripts: [
      {
        matches: ['https://banhang.shopee.vn/*'],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
  };

  const backgroundJs = `// CashKit Shopee Shield — Native OS Desktop Alert Service Worker
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== 'CK_HIGH_RISK_ORDER') return;
  const title = msg.riskLevel === 'high'
    ? '🚨 CẢNH BÁO ĐỎ BOM/TRÁO SHOPEE (' + msg.riskScore + '/100)'
    : '⚠️ CẦN XÁC NHẬN ĐƠN COD (' + msg.riskScore + '/100)';
  const body = (msg.orderSn ? 'Mã đơn: ' + msg.orderSn + ' — ' : '') + (msg.reason || 'Kiểm tra ngay trước khi đóng gói!');
  chrome.notifications.create('ck-order-' + (msg.orderSn || Date.now()), {
    type: 'basic',
    iconUrl: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTYiIGZpbGw9IiNkYzI2MjYiLz48dGV4dCB4PSIzMiIgeT0iNDQiIGZvbnQtc2l6ZT0iMzQiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZpbGw9IiNmZmYiPiE8L3RleHQ+PC9zdmc+',
    title,
    message: body,
    priority: 2,
  });
});
`;

  const contentJs = `// CashKit Shopee Shield — Read-Only Order Risk Scanner for banhang.shopee.vn
(function () {
  const API_ORIGIN = ${JSON.stringify(cleanOrigin)};
  const SHIELD_TOKEN = ${JSON.stringify(shieldToken)};
  const SHOP_NAME = ${JSON.stringify(shopName || 'Shopee Seller')};
  const scannedCards = new WeakSet();
  const alertedOrders = new Set();
  let scanTimer = null;

  function speakVietnameseAlert(orderSn, riskScore, riskLevel) {
    try {
      if (!('speechSynthesis' in window)) return;
      const msg =
        riskLevel === 'high'
          ? 'Cảnh báo CashKit! Đơn hàng mới ' + (orderSn ? orderSn.slice(-6) : '') + ' có nguy cơ bom hoặc tráo hàng ' + riskScore + ' điểm. Vui lòng quay video đóng gói!'
          : 'Lưu ý CashKit! Đơn hàng mới ' + (orderSn ? orderSn.slice(-6) : '') + ' cần nhắn xác nhận C O D trước khi gửi.';
      const utter = new SpeechSynthesisUtterance(msg);
      utter.lang = 'vi-VN';
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore autoplay block
    }
  }

  function triggerAutoDesktopAlert(res, rawOrder) {
    if (res.riskLevel !== 'high' && res.riskLevel !== 'medium') return;
    const key = rawOrder.orderSn || rawOrder.buyerUsername || String(Date.now());
    if (alertedOrders.has(key)) return;
    alertedOrders.add(key);
    try {
      if (chrome && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({
          type: 'CK_HIGH_RISK_ORDER',
          orderSn: rawOrder.orderSn,
          riskScore: res.riskScore,
          riskLevel: res.riskLevel,
          reason: (res.reasons && res.reasons[0]) || '',
        });
      }
    } catch {
      // ignore
    }
    if (res.riskLevel === 'high') {
      speakVietnameseAlert(rawOrder.orderSn, res.riskScore, res.riskLevel);
    }
  }

  function parseOrderFromCard(card) {
    const text = (card.innerText || '').trim();
    const orderMatch = text.match(/\\b(2[4-9]\\d{4}[A-Z0-9]{6,10})\\b/);
    if (!orderMatch) return null;
    const orderSn = orderMatch[1].toUpperCase();

    let buyerUsername = '';
    const userEl = card.querySelector('[class*="buyer"], [class*="username"], a[href*="/portal/sale/order"]');
    if (userEl) {
      const candidate = (userEl.textContent || '').trim().split(/\\s+/)[0] || '';
      if (/^[a-zA-Z0-9._-]{3,40}$/.test(candidate) && candidate !== orderSn) {
        buyerUsername = candidate;
      }
    }
    const phoneMatch = text.match(/(\\*{4,9}\\d{2,4})/) || text.match(/(?:\\+?84|0)[35789][\\d\\s.-]{7,11}/);
    const codMatch = text.match(/₫\\s*([\\d.,]+)/) || text.match(/([\\d.,]+)\\s*(?:đ|₫)/i);
    const codAmountVnd = codMatch ? Number(codMatch[1].replace(/[^\\d]/g, '')) || 0 : 0;

    return {
      orderSn,
      buyerUsername,
      phone: phoneMatch ? phoneMatch[0] : '',
      address: text.slice(0, 220),
      codAmountVnd,
      rawNote: text.slice(0, 350),
    };
  }

  function renderBadge(card, res, rawOrder) {
    if (card.querySelector('.ck-shield-bar')) return;
    const bar = document.createElement('div');
    bar.className = 'ck-shield-bar';
    const bg =
      res.riskLevel === 'high'
        ? '#450a0a'
        : res.riskLevel === 'medium'
        ? '#451a03'
        : '#022c22';
    const border =
      res.riskLevel === 'high'
        ? '#ef4444'
        : res.riskLevel === 'medium'
        ? '#f59e0b'
        : '#10b981';
    const label =
      res.riskLevel === 'high'
        ? '🔴 CẢNH BÁO BOM/TRÁO (' + res.riskScore + '/100)'
        : res.riskLevel === 'medium'
        ? '🟡 CẦN XÁC NHẬN COD (' + res.riskScore + '/100)'
        : '🟢 AN TOÀN (' + res.riskScore + '/100)';

    bar.style.cssText =
      'margin:6px 0;padding:8px 12px;border-radius:10px;border:1px solid ' +
      border +
      ';background:' +
      bg +
      ';color:#f8fafc;font-size:12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-family:system-ui,sans-serif;';

    const info = document.createElement('div');
    info.textContent = label + ' — ' + (res.reasons && res.reasons[0] ? res.reasons[0] : '');

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:6px;';

    const reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.textContent = '🚫 Báo Bom/Tráo';
    reportBtn.style.cssText =
      'background:#dc2626;color:#fff;border:none;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;';
    reportBtn.addEventListener('click', async function (e) {
      e.stopPropagation();
      const note = prompt('Nhập lý do báo cáo cho đơn ' + rawOrder.orderSn + ' (bom hàng / tráo hàng):', 'Bom hàng COD không nghe máy');
      if (!note) return;
      try {
        const resp = await fetch(API_ORIGIN + '/api/shield/blacklist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shield-Token': SHIELD_TOKEN },
          body: JSON.stringify({
            buyerUsername: rawOrder.buyerUsername,
            phone: rawOrder.phone,
            orderSn: rawOrder.orderSn,
            category: /tráo|rỗng/i.test(note) ? 'trao_hang' : 'bom_hang',
            evidenceNote: note,
            shareCommunity: true,
          }),
        });
        alert(resp.ok ? '✅ Đã lưu vào Danh Sách Đen CashKit Shield!' : '⚠️ Không thể lưu (kiểm tra SĐT hoặc Username người mua).');
      } catch {
        alert('⚠️ Lỗi kết nối tới CashKit Shield.');
      }
    });

    const videoLink = document.createElement('a');
    videoLink.href = API_ORIGIN + '/app/shield?tab=camera&order=' + encodeURIComponent(rawOrder.orderSn);
    videoLink.target = '_blank';
    videoLink.rel = 'noreferrer';
    videoLink.textContent = '🎥 Quay Video Đóng Gói';
    videoLink.style.cssText =
      'background:#0f172a;color:#34d399;border:1px solid #10b981;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:700;text-decoration:none;';

    actions.appendChild(videoLink);
    actions.appendChild(reportBtn);
    bar.appendChild(info);
    bar.appendChild(actions);
    card.prepend(bar);
  }

  async function scanVisibleOrders() {
    const candidates = Array.from(
      document.querySelectorAll('.order-item, [class*="order-item"], [class*="order-card"], tr')
    );
    const batch = [];
    for (const card of candidates) {
      if (scannedCards.has(card) || card.querySelector('.ck-shield-bar')) continue;
      const parsed = parseOrderFromCard(card);
      if (!parsed) continue;
      scannedCards.add(card);
      batch.push({ card, order: parsed });
      if (batch.length >= 20) break;
    }
    if (batch.length === 0) return;

    try {
      const resp = await fetch(API_ORIGIN + '/api/shield/scan-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shield-Token': SHIELD_TOKEN },
        body: JSON.stringify({
          source: 'banhang_extension',
          orders: batch.map((b) => b.order),
        }),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      const results = Array.isArray(data.results) ? data.results : [];
      results.forEach((res, idx) => {
        if (batch[idx]) {
          renderBadge(batch[idx].card, res, batch[idx].order);
          triggerAutoDesktopAlert(res, batch[idx].order);
        }
      });
    } catch {
      // silent retry on next mutation
    }
  }

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanVisibleOrders, 1200);
  }

  const badge = document.createElement('div');
  badge.textContent = '🛡️ CashKit Auto-Shield ON · ' + SHOP_NAME;
  badge.style.cssText =
    'position:fixed;bottom:14px;right:14px;z-index:99999;background:#020617;color:#34d399;border:1px solid #10b981;padding:7px 12px;border-radius:999px;font-size:11px;font-weight:700;box-shadow:0 8px 24px rgba(0,0,0,.35);font-family:system-ui,sans-serif;';
  document.body.appendChild(badge);

  const obs = new MutationObserver(scheduleScan);
  obs.observe(document.body, { childList: true, subtree: true });
  setInterval(scanVisibleOrders, 15000);
  scheduleScan();
})();
`;

  const popupHtml = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>CashKit Shopee Shield</title>
<style>
  body { width: 320px; margin: 0; padding: 14px; background: #020617; color: #f8fafc; font-family: system-ui, sans-serif; }
  h1 { font-size: 14px; margin: 0 0 8px; color: #34d399; }
  input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #fff; margin-bottom: 8px; font-size: 12px; }
  button { width: 100%; padding: 9px; border-radius: 8px; border: none; background: #10b981; color: #020617; font-weight: 800; cursor: pointer; font-size: 12px; }
  #out { margin-top: 10px; font-size: 12px; line-height: 1.45; white-space: pre-wrap; padding: 8px; border-radius: 8px; background: #0f172a; border: 1px solid #1e293b; display: none; }
</style>
</head>
<body>
  <h1>🛡️ CashKit Shopee Shield</h1>
  <input id="q" placeholder="Nhập SĐT, @username hoặc ******78..." />
  <button id="btn">Tra Cứu Bom / Tráo Hàng</button>
  <div id="out"></div>
  <script src="popup.js"></script>
</body>
</html>`;

  const popupJs = `const API_ORIGIN = ${JSON.stringify(cleanOrigin)};
const SHIELD_TOKEN = ${JSON.stringify(shieldToken)};
document.getElementById('btn').addEventListener('click', async () => {
  const val = document.getElementById('q').value.trim();
  const out = document.getElementById('out');
  if (!val) return;
  out.style.display = 'block';
  out.textContent = 'Đang quét cơ sở dữ liệu...';
  const isPhone = /\\d{2,}/.test(val) && (/^[+\\d\\s.*-]+$/.test(val));
  try {
    const resp = await fetch(API_ORIGIN + '/api/shield/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shield-Token': SHIELD_TOKEN },
      body: JSON.stringify(isPhone ? { phone: val } : { buyerUsername: val }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      out.textContent = '⚠️ ' + (data.error || 'Lỗi tra cứu');
      return;
    }
    const r = data.results && data.results[0];
    if (!r) return;
    out.textContent = 'Điểm rủi ro: ' + r.riskScore + '/100 (' + r.riskLevel.toUpperCase() + ')\\n' + r.reasons.join('\\n');
  } catch {
    out.textContent = '⚠️ Không thể kết nối CashKit Shield.';
  }
});`;

  const readmeTxt = `HUONG DAN CAI DAT EXTENSION CASHKIT SHOPEE SHIELD (CHROME / EDGE / COC COC)
===========================================================================
1. Giai nen file .ZIP nay vao mot thu muc (vi du: D:\\CashKit-Extension).
2. Mo trinh duyet Chrome / Coc Coc -> go len thanh dia chi: chrome://extensions
3. Bat cong tac "Che do danh cho nha phat trien" (Developer mode) o goc tren ben phai.
4. Bam nut "Tai tien ich da giai nen" (Load unpacked) -> chon thu muc vua giai nen.
5. Mo https://banhang.shopee.vn/portal/sale/order -> Extension se TU DONG hien nhan canh bao Xanh / Vang / Do ngay ben canh moi don hang!

LUU Y BAO MAT: Extension chi doc thong tin don hien thi tren man hinh va KHONG BAO GIO thu thap cookie hay mat khau Shopee cua ban.
`;

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('background.js', backgroundJs);
  zip.file('content.js', contentJs);
  zip.file('popup.html', popupHtml);
  zip.file('popup.js', popupJs);
  zip.file('HUONG_DAN_CAI_DAT.txt', readmeTxt);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export function buildShopeeSellerAppMacro(apiOrigin: string, shieldToken: string): string {
  const cleanOrigin = apiOrigin.replace(/\/+$/, '');
  const template = {
    name: 'CashKit Shield — Tự Động Cảnh Báo Đơn Shopee Seller Center',
    description:
      'Tự động lắng nghe thông báo đơn mới / yêu cầu trả hàng từ App Shopee & Shopee Seller Center trên Android rồi gửi sang CashKit Shield để cảnh báo bom/tráo hàng tức thì.',
    instructions: [
      '1. Cài đặt app MacroDroid miễn phí trên Google Play.',
      '2. Tạo Macro mới -> Trigger: Notification Received -> chọn ứng dụng Shopee & Shopee Seller Center (com.shopee.vn, com.shopee.vn.seller).',
      '3. Action: HTTP Request -> POST -> nhập URL, Header và Body JSON bên dưới.',
      '4. Lưu Macro -> Từ nay mọi thông báo đơn mới trên App Shopee Seller Center sẽ tự động quét và báo động qua CashKit + Telegram trong 2 giây!',
    ],
    trigger: {
      type: 'notification_received',
      packages: ['com.shopee.vn', 'com.shopee.vn.seller', 'com.shopee.vn.int'],
      matchText: '*',
    },
    action: {
      type: 'http_post',
      url: `${cleanOrigin}/api/shield/ingest/mobile`,
      headers: {
        'Content-Type': 'application/json',
        'X-Shield-Token': shieldToken,
      },
      bodyTemplate: {
        title: '{not_title}',
        text: '{not_text}',
        app: '{not_app_package}',
      },
    },
  };
  return JSON.stringify(template, null, 2);
}
