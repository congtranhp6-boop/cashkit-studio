import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  Chrome,
  Copy,
  Crown,
  Download,
  KeyRound,
  Link2,
  Loader2,
  Printer,
  Radar,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Video,
} from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../lib/authContext';
import { formatDateTime, formatVnd } from '../lib/banks';

interface ShieldMatchedDetail {
  scope: 'own_shop' | 'community';
  matchType: 'phone_exact' | 'username_exact' | 'masked_tail_name';
  category: string;
  categoryLabel: string;
  phoneMasked: string;
  buyerUsername: string;
  evidenceNote: string;
  createdAt: number;
}

interface ShieldScanResult {
  orderSn: string;
  buyerUsername: string;
  recipientName: string;
  phoneMasked: string;
  addressSnippet: string;
  codAmountVnd: number;
  riskScore: number;
  riskLevel: 'low' | 'medium' | 'high';
  reasons: string[];
  actions: string[];
  chatTemplate: string;
  matchedReports: number;
  matches: ShieldMatchedDetail[];
}

interface ShieldAlertItem {
  id: number;
  source: string;
  order_sn: string;
  buyer_username: string;
  recipient_name: string;
  phone_masked: string;
  address_snippet: string;
  cod_amount_vnd: number;
  risk_score: number;
  risk_level: 'low' | 'medium' | 'high';
  reasons: string[];
  actions: string[];
  matched_reports: number;
  notified_telegram: boolean;
  created_at: number;
}

interface BlacklistItem {
  id: number;
  buyer_username: string;
  recipient_name: string;
  phone: string;
  phone_masked: string;
  address_note: string;
  category: string;
  category_label: string;
  order_sn: string;
  evidence_note: string;
  share_community: boolean;
  created_at: number;
}

interface ShieldDashboardResp {
  settings: {
    shop_name: string;
    shopee_shop_id: string;
    shield_token_preview: string;
    telegram_bot_token_set: boolean;
    telegram_bot_token: string;
    telegram_chat_id: string;
    alert_threshold: number;
    auto_alert_telegram: boolean;
    webhook_url: string;
    mobile_ingest_url: string;
  };
  blacklist: BlacklistItem[];
  alerts: ShieldAlertItem[];
  latestAlertId: number;
  stats: {
    ownBlacklistCount: number;
    communityTrustedCount: number;
    highRiskAlertsCount: number;
    usedScansToday: number;
    dailyScanLimit: number | null;
    blacklistLimit: number | null;
  };
}

function playWarningSiren(highRisk = true) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const pulses = highRisk ? [880, 660, 920] : [620, 740];
    pulses.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = highRisk ? 'sawtooth' : 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.09, ctx.currentTime + idx * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.22 + 0.19);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.22);
      osc.stop(ctx.currentTime + idx * 0.22 + 0.2);
    });
  } catch {
    // ignore autoplay restrictions
  }
}

const SOURCE_LABELS: Record<string, string> = {
  manual: 'Quét thủ công',
  banhang_extension: 'Extension banhang.shopee.vn (Auto)',
  extension_popup: 'Extension Popup',
  mobile_app: 'App Shopee Seller Center (Auto)',
  shopee_open_api: 'Shopee Open API Webhook (Auto)',
  bio_store_order: 'Đơn mới Bio-Store (Auto)',
};

const SAMPLE_SHOPEE_DUMP = `Mã đơn hàng: 261216BOM9988A
Người mua: @user839201948
Người nhận: Nguyễn Văn Thử
SĐT: ******78
Địa chỉ: Ngã ba khu công nghiệp không số nhà, gọi điện ra lấy, Hà Nội
Thanh toán COD: 1.650.000đ

Mã đơn hàng: 261216SAFE1122
Người mua: @minhanh_decor
Người nhận: Lê Minh Anh
SĐT: 0912345611
Địa chỉ: Số 45 Đường Lê Lợi, Quận 1, TP. HCM
Thanh toán COD: 245.000đ`;

export function ShopeeShieldPage() {
  const { user, openUpgradeModal } = useAuth();
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as 'radar' | 'camera' | 'blacklist' | 'connect') || 'radar';
  const [tab, setTab] = useState<'radar' | 'camera' | 'blacklist' | 'connect'>(
    ['radar', 'camera', 'blacklist', 'connect'].includes(initialTab) ? initialTab : 'radar'
  );

  const [dash, setDash] = useState<ShieldDashboardResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Live Radar Alarm state (ON BY DEFAULT — synced with global SSE watcher in DashboardLayout)
  const [radarActive, setRadarActive] = useState(
    () => localStorage.getItem('ck_auto_shield') !== 'off'
  );
  const [voiceOn, setVoiceOn] = useState(
    () => localStorage.getItem('ck_voice_shield') !== 'off'
  );
  const latestAlertIdRef = useRef<number>(0);
  const [livePopupAlert, setLivePopupAlert] = useState<ShieldAlertItem | null>(null);

  // Tab 1: Scanner state
  const [scanMode, setScanMode] = useState<'bulk' | 'single'>('bulk');
  const [rawText, setRawText] = useState('');
  const [sOrderSn, setSOrderSn] = useState('');
  const [sUsername, setSUsername] = useState('');
  const [sName, setSName] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sProvince, setSProvince] = useState('');
  const [sAddress, setSAddress] = useState('');
  const [sCod, setSCod] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<ShieldScanResult[]>([]);
  const [copiedId, setCopiedId] = useState('');

  // Tab 2: Anti-Swap Packing Video Camera state
  const [camOrderSn, setCamOrderSn] = useState(() => searchParams.get('order') || '');
  const [camBuyer, setCamBuyer] = useState('');
  const [camWeightNote, setCamWeightNote] = useState('Nguyên seal · Đủ phụ kiện · Đã cân kiểm');
  const [camActive, setCamActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recordedUrl, setRecordedUrl] = useState('');
  const [camError, setCamError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number>(0);

  // Tab 3: Blacklist form state
  const [blUsername, setBlUsername] = useState('');
  const [blName, setBlName] = useState('');
  const [blPhone, setBlPhone] = useState('');
  const [blProvince, setBlProvince] = useState('');
  const [blAddress, setBlAddress] = useState('');
  const [blOrderSn, setBlOrderSn] = useState('');
  const [blCategory, setBlCategory] = useState<'bom_hang' | 'trao_hang' | 'hoan_hang_rac' | 'boom_ao'>('bom_hang');
  const [blNote, setBlNote] = useState('');
  const [blShare, setBlShare] = useState(true);
  const [blSearch, setBlSearch] = useState('');
  const [savingBl, setSavingBl] = useState(false);

  // Tab 4: Connect & Settings state
  const [shopName, setShopName] = useState('');
  const [shopeeShopId, setShopeeShopId] = useState('');
  const [tgBotToken, setTgBotToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [alertThreshold, setAlertThreshold] = useState(50);
  const [autoAlertTg, setAutoAlertTg] = useState(true);
  const [revealedToken, setRevealedToken] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingTg, setTestingTg] = useState(false);

  const loadDashboard = async () => {
    try {
      const data = await apiFetch<ShieldDashboardResp>('/api/shield/dashboard');
      setDash(data);
      latestAlertIdRef.current = Math.max(latestAlertIdRef.current, data.latestAlertId);
      setShopName(data.settings.shop_name);
      setShopeeShopId(data.settings.shopee_shop_id);
      setTgBotToken(data.settings.telegram_bot_token);
      setTgChatId(data.settings.telegram_chat_id);
      setAlertThreshold(data.settings.alert_threshold);
      setAutoAlertTg(data.settings.auto_alert_telegram);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  // Sync real-time incoming SSE alerts pushed from DashboardLayout (<50ms)
  useEffect(() => {
    const onLiveAlert = (ev: Event) => {
      const alert = (ev as CustomEvent<ShieldAlertItem>).detail;
      if (!alert || !alert.id) return;
      latestAlertIdRef.current = Math.max(latestAlertIdRef.current, alert.id);
      setDash((prev) =>
        prev
          ? {
              ...prev,
              alerts: [alert, ...prev.alerts.filter((a) => a.id !== alert.id)].slice(0, 40),
              stats: {
                ...prev.stats,
                usedScansToday: prev.stats.usedScansToday + 1,
                highRiskAlertsCount:
                  prev.stats.highRiskAlertsCount + (alert.risk_level === 'high' ? 1 : 0),
              },
            }
          : prev
      );
      if (alert.risk_score >= alertThreshold) {
        setLivePopupAlert(alert);
      }
    };
    const onToggleSync = (ev: Event) => {
      setRadarActive(Boolean((ev as CustomEvent<boolean>).detail));
    };
    window.addEventListener('ck-shield-alert', onLiveAlert);
    window.addEventListener('ck-auto-shield-toggle', onToggleSync);
    return () => {
      window.removeEventListener('ck-shield-alert', onLiveAlert);
      window.removeEventListener('ck-auto-shield-toggle', onToggleSync);
    };
  }, [alertThreshold]);

  // Recording timer
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setRecSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  // Cleanup camera stream on unmount
  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const toggleLiveRadar = async () => {
    const next = !radarActive;
    setRadarActive(next);
    localStorage.setItem('ck_auto_shield', next ? 'on' : 'off');
    window.dispatchEvent(new CustomEvent('ck-auto-shield-toggle', { detail: next }));
    if (next) {
      if ('Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission().catch(() => {});
      }
      playWarningSiren(false);
      setMsg('🔔 Auto Cảnh Báo Đơn Hàng đang BẬT (Miễn phí 100%)! Mọi đơn mới từ banhang.shopee.vn, App Shopee Seller Center & Bio-Store sẽ tự động hú còi + đọc giọng nói tức thì.');
    } else {
      setMsg('Đã tạm tắt còi Radar trên trình duyệt (Telegram vẫn báo 24/7 nếu bạn đã cấu hình).');
    }
  };

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    localStorage.setItem('ck_voice_shield', next ? 'on' : 'off');
  };

  const handleCopy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const runScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setScanning(true);
    setErr('');
    setMsg('');
    try {
      const payload =
        scanMode === 'bulk'
          ? { rawText }
          : {
              orderSn: sOrderSn,
              buyerUsername: sUsername,
              recipientName: sName,
              phone: sPhone,
              province: sProvince,
              address: sAddress,
              codAmountVnd: Number(sCod) || 0,
            };
      const res = await apiFetch<{ results: ShieldScanResult[] }>('/api/shield/scan', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setScanResults(res.results);
      if (res.results.some((r) => r.riskLevel === 'high')) {
        playWarningSiren(true);
      }
      await loadDashboard();
    } catch (e2) {
      if (e2 instanceof ApiError && e2.code === 'PLAN_LIMIT_REACHED') {
        openUpgradeModal(e2.message);
      } else {
        setErr((e2 as Error).message);
      }
    } finally {
      setScanning(false);
    }
  };

  const submitBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBl(true);
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/shield/blacklist', {
        method: 'POST',
        body: JSON.stringify({
          buyerUsername: blUsername,
          recipientName: blName,
          phone: blPhone,
          province: blProvince,
          addressNote: blAddress,
          orderSn: blOrderSn,
          category: blCategory,
          evidenceNote: blNote,
          shareCommunity: blShare,
        }),
      });
      setBlUsername('');
      setBlName('');
      setBlPhone('');
      setBlProvince('');
      setBlAddress('');
      setBlOrderSn('');
      setBlNote('');
      setMsg('✅ Đã lưu đối tượng vào Danh Sách Đen Lá Chắn Shopee!');
      await loadDashboard();
    } catch (e2) {
      if (e2 instanceof ApiError && e2.code === 'PLAN_LIMIT_REACHED') {
        openUpgradeModal(e2.message);
      } else {
        setErr((e2 as Error).message);
      }
    } finally {
      setSavingBl(false);
    }
  };

  const deleteBlacklist = async (id: number) => {
    await apiFetch(`/api/shield/blacklist/${id}`, { method: 'DELETE' });
    await loadDashboard();
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/shield/settings', {
        method: 'PUT',
        body: JSON.stringify({
          shop_name: shopName,
          shopee_shop_id: shopeeShopId,
          telegram_bot_token: tgBotToken,
          telegram_chat_id: tgChatId,
          alert_threshold: alertThreshold,
          auto_alert_telegram: autoAlertTg,
        }),
      });
      setMsg('✅ Đã lưu cấu hình Lá Chắn Shopee & Báo động Telegram!');
      await loadDashboard();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setSavingSettings(false);
    }
  };

  const rotateToken = async () => {
    setErr('');
    try {
      const res = await apiFetch<{ shieldToken: string; preview: string }>('/api/shield/token/rotate', {
        method: 'POST',
      });
      setRevealedToken(res.shieldToken);
      setMsg('🔑 Đã tạo X-Shield-Token mới! Token cũ đã bị vô hiệu hóa ngay lập tức.');
      await loadDashboard();
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  };

  const sendTelegramTest = async () => {
    setTestingTg(true);
    setErr('');
    setMsg('');
    try {
      await apiFetch('/api/shield/telegram/test', { method: 'POST' });
      setMsg('📨 Đã gửi tin nhắn cảnh báo thử tới Telegram của bạn! Hãy kiểm tra điện thoại.');
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setTestingTg(false);
    }
  };

  const downloadProtectedFile = async (url: string, filename: string) => {
    setErr('');
    const resp = await fetch(url, { credentials: 'include' });
    if (!resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as { code?: string; error?: string };
      if (resp.status === 402 || data.code === 'PLAN_LIMIT_REACHED') {
        openUpgradeModal(data.error || 'Tính năng kết nối tự động dành cho gói Pro / Lifetime!');
        return;
      }
      setErr(data.error || 'Không tải được file cấu hình.');
      return;
    }
    const blob = await resp.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setMsg(`✅ Đã tải xuống ${filename}! Mở file hướng dẫn để kích hoạt trong 30 giây.`);
  };

  // ---- Tab 2: Live Anti-Swap Packing Camera with Burned-In Timestamp & Order SN ----
  const startCamera = async () => {
    setCamError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);

      const drawFrame = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState >= 2) {
          const w = video.videoWidth || 1280;
          const h = video.videoHeight || 720;
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const nowStr = new Date().toLocaleString('vi-VN', { hour12: false });
            // Top tamper-evident bar
            ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
            ctx.fillRect(0, 0, w, 58);
            ctx.fillStyle = '#34d399';
            ctx.font = 'bold 20px monospace';
            ctx.fillText(`CASHKIT ANTI-SWAP EVIDENCE · ${nowStr} (GMT+7)`, 18, 36);

            // Bottom order metadata bar
            ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
            ctx.fillRect(0, h - 68, w, 68);
            ctx.fillStyle = '#facc15';
            ctx.font = 'bold 22px monospace';
            ctx.fillText(
              `MÃ ĐƠN: ${(camOrderSn || 'CHƯA NHẬP').toUpperCase()}  |  SHOP: ${(shopName || user?.name || 'CASHKIT').toUpperCase()}`,
              18,
              h - 36
            );
            ctx.fillStyle = '#e2e8f0';
            ctx.font = '16px sans-serif';
            ctx.fillText(
              `${camBuyer ? `Khách: @${camBuyer} · ` : ''}${camWeightNote}`,
              18,
              h - 12
            );
          }
        }
        rafRef.current = requestAnimationFrame(drawFrame);
      };
      rafRef.current = requestAnimationFrame(drawFrame);
    } catch {
      setCamError('Không truy cập được Camera/Micro. Hãy cấp quyền Camera cho trình duyệt (chỉ chạy trên HTTPS/localhost).');
    }
  };

  const stopCamera = () => {
    if (recording) stopRecording();
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCamActive(false);
  };

  const startRecording = () => {
    const canvas = canvasRef.current;
    if (!canvas || !camActive) return;
    setRecordedUrl('');
    setRecSeconds(0);
    chunksRef.current = [];
    const canvasStream = canvas.captureStream(24);
    const audioTracks = streamRef.current?.getAudioTracks() || [];
    if (audioTracks[0]) canvasStream.addTrack(audioTracks[0]);

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const rec = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: 1_800_000 });
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      setRecordedUrl(url);
    };
    rec.start(500);
    recorderRef.current = rec;
    setRecording(true);
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
  };

  const filteredBlacklist = (dash?.blacklist || []).filter((item) => {
    if (!blSearch.trim()) return true;
    const q = blSearch.trim().toLowerCase();
    return (
      item.buyer_username.toLowerCase().includes(q) ||
      item.recipient_name.toLowerCase().includes(q) ||
      item.phone.toLowerCase().includes(q) ||
      item.order_sn.toLowerCase().includes(q) ||
      item.evidence_note.toLowerCase().includes(q)
    );
  });

  if (loading) {
    return <div className="py-20 text-center text-sm text-slate-400">Đang khởi động Lá Chắn Chống Bom & Tráo Hàng Shopee...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Header + Live Radar Switch */}
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-rose-500/25 bg-gradient-to-r from-slate-900 via-slate-900 to-rose-950/35 p-6 lg:flex-row lg:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
            <ShieldAlert className="h-3.5 w-3.5" /> MIỄN PHÍ 100% · Tự Động Cảnh Báo Khi Có Đơn Mới
          </div>
          <h1 className="mt-2 text-2xl font-black text-white sm:text-3xl">
            Radar Cảnh Báo Bom &amp; Tráo Hàng Shopee Tự Động 24/7
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Dùng miễn phí không giới hạn! Nhận diện khách bom COD &amp; tráo hàng ngay cả khi Shopee ẩn SĐT (<code className="text-amber-300">******78</code>). Tự động hú còi + đọc tiếng Việt khi có đơn từ{' '}
            <strong className="text-slate-200">banhang.shopee.vn</strong> &amp;{' '}
            <strong className="text-slate-200">App Shopee Seller Center</strong>.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={toggleLiveRadar}
            className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold transition ${
              radarActive
                ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25'
                : 'border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            }`}
          >
            {radarActive ? <BellRing className="h-4 w-4 animate-bounce" /> : <Bell className="h-4 w-4" />}
            {radarActive ? 'AUTO BÁO ĐỘNG: ĐANG BẬT' : 'Bật Auto Báo Động'}
          </button>
          <button
            type="button"
            onClick={toggleVoice}
            className={`rounded-2xl border px-3.5 py-3 text-xs font-bold ${
              voiceOn
                ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            {voiceOn ? '🔊 Đọc Giọng Nói: BẬT' : '🔇 Giọng Nói: TẮT'}
          </button>
        </div>
      </div>

      {/* Real-time Incoming Red Alert Popup */}
      {livePopupAlert && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-rose-500 bg-rose-950/90 p-4 text-rose-100 shadow-2xl">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-rose-400" />
            <div>
              <p className="text-sm font-black">
                🚨 CẢNH BÁO ĐƠN MỚI RỦI RO {livePopupAlert.risk_score}/100 ({SOURCE_LABELS[livePopupAlert.source] || livePopupAlert.source})
              </p>
              <p className="mt-0.5 text-xs text-rose-200">
                {livePopupAlert.order_sn && `Mã đơn: ${livePopupAlert.order_sn} · `}
                {livePopupAlert.buyer_username && `@${livePopupAlert.buyer_username} · `}
                {livePopupAlert.reasons[0]}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setCamOrderSn(livePopupAlert.order_sn);
                setCamBuyer(livePopupAlert.buyer_username);
                setTab('camera');
                setLivePopupAlert(null);
              }}
              className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-extrabold text-slate-950"
            >
              🎥 Quay Video Ngay
            </button>
            <button
              type="button"
              onClick={() => setLivePopupAlert(null)}
              className="rounded-xl border border-rose-400/40 px-3 py-1.5 text-xs font-bold text-rose-200"
            >
              Đã biết
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Danh Sách Đen Của Shop</p>
          <p className="mt-1 text-2xl font-black text-white">
            {dash?.stats.ownBlacklistCount || 0}
            {dash?.stats.blacklistLimit !== null && (
              <span className="ml-1 text-xs font-semibold text-slate-500">/{dash?.stats.blacklistLimit}</span>
            )}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Cộng Đồng Seller Bảo Vệ</p>
          <p className="mt-1 text-2xl font-black text-emerald-400">{dash?.stats.communityTrustedCount || 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Đơn Rủi Ro Đỏ Đã Chặn</p>
          <p className="mt-1 text-2xl font-black text-rose-400">{dash?.stats.highRiskAlertsCount || 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs text-slate-400">Lượt Quét Hôm Nay</p>
          <p className="mt-1 text-2xl font-black text-amber-300">
            {dash?.stats.usedScansToday || 0}
            {dash?.stats.dailyScanLimit !== null && (
              <span className="ml-1 text-xs font-semibold text-slate-500">/{dash?.stats.dailyScanLimit}</span>
            )}
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-1.5">
        {[
          { id: 'radar', label: '1. Radar Quét Đơn', icon: Radar },
          { id: 'camera', label: '2. Quay Video Chống Tráo & Tem Seal', icon: Camera },
          { id: 'blacklist', label: '3. Danh Sách Đen Bom/Tráo', icon: ShieldAlert },
          { id: 'connect', label: '4. Liên Kết Web & App Shopee', icon: Link2 },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id as typeof tab);
                setErr('');
                setMsg('');
              }}
              className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition ${
                tab === item.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {msg && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-300">
          ⚠️ {err}
        </div>
      )}

      {/* ================= TAB 1: RADAR & SCANNER ================= */}
      {tab === 'radar' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.15fr_0.85fr]">
          <div className="space-y-5">
            <form onSubmit={runScan} className="rounded-3xl border border-slate-800 bg-slate-900/75 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-white">Quét Kiểm Tra Rủi Ro Đơn Hàng Shopee</h2>
                <div className="flex rounded-xl bg-slate-950 p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setScanMode('bulk')}
                    className={`rounded-lg px-3 py-1.5 ${scanMode === 'bulk' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}
                  >
                    Dán Hàng Loạt (banhang.shopee.vn)
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanMode('single')}
                    className={`rounded-lg px-3 py-1.5 ${scanMode === 'single' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}
                  >
                    Nhập Chi Tiết 1 Đơn
                  </button>
                </div>
              </div>

              {scanMode === 'bulk' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-slate-400">
                      Bấm <kbd className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">Ctrl+A, Ctrl+C</kbd> trên trang Quản Lý Đơn Hàng Shopee hoặc Phiếu Gửi Hàng rồi dán vào đây (tối đa 25 đơn/lần):
                    </label>
                    <button
                      type="button"
                      onClick={() => setRawText(SAMPLE_SHOPEE_DUMP)}
                      className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-500/20"
                    >
                      ⚡ Nạp Mẫu Test
                    </button>
                  </div>
                  <textarea
                    rows={6}
                    required
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder="Dán nội dung đơn hàng Shopee (Mã đơn, @username, SĐT hoặc ******78, Địa chỉ, tiền COD)..."
                    className="w-full rounded-2xl border border-slate-700 bg-slate-950 p-3.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    value={sOrderSn}
                    onChange={(e) => setSOrderSn(e.target.value.toUpperCase())}
                    placeholder="Mã đơn Shopee (VD: 261216ABCXYZ)"
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs font-mono text-white"
                  />
                  <input
                    value={sUsername}
                    onChange={(e) => setSUsername(e.target.value)}
                    placeholder="Username người mua (VD: @user839201948)"
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white"
                  />
                  <input
                    value={sName}
                    onChange={(e) => setSName(e.target.value)}
                    placeholder="Họ tên người nhận"
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white"
                  />
                  <input
                    value={sPhone}
                    onChange={(e) => setSPhone(e.target.value)}
                    placeholder="SĐT đầy đủ hoặc SĐT ẩn Shopee (******78)"
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs font-mono text-white"
                  />
                  <input
                    value={sProvince}
                    onChange={(e) => setSProvince(e.target.value)}
                    placeholder="Tỉnh / Thành phố (VD: Hà Nội)"
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white"
                  />
                  <input
                    type="number"
                    min={0}
                    value={sCod}
                    onChange={(e) => setSCod(e.target.value)}
                    placeholder="Tiền thu hộ COD (VNĐ, VD: 1200000)"
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white"
                  />
                  <input
                    value={sAddress}
                    onChange={(e) => setSAddress(e.target.value)}
                    placeholder="Địa chỉ giao hàng chi tiết..."
                    className="sm:col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={scanning}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 py-3 text-sm font-extrabold text-slate-950 hover:brightness-110 disabled:opacity-60"
              >
                {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radar className="h-4 w-4" />}
                Quét Phân Tích Rủi Ro Bom &amp; Tráo Hàng Ngay
              </button>
            </form>

            {/* Scan Results */}
            {scanResults.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-300">
                  Kết Quả Phân Tích ({scanResults.length} đơn)
                </h3>
                {scanResults.map((r, idx) => (
                  <div
                    key={`${r.orderSn}-${idx}`}
                    className={`rounded-3xl border p-5 space-y-3 ${
                      r.riskLevel === 'high'
                        ? 'border-rose-500/60 bg-rose-950/30'
                        : r.riskLevel === 'medium'
                        ? 'border-amber-500/50 bg-amber-950/20'
                        : 'border-emerald-500/40 bg-emerald-950/15'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-bold text-slate-300">
                          {r.orderSn || `ĐƠN #${idx + 1}`}
                        </span>
                        <p className="text-sm font-black text-white">
                          {[r.buyerUsername ? `@${r.buyerUsername}` : '', r.recipientName, r.phoneMasked]
                            .filter(Boolean)
                            .join(' · ') || 'Thông tin từ văn bản dán'}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-3.5 py-1 text-xs font-black ${
                          r.riskLevel === 'high'
                            ? 'bg-rose-500 text-white'
                            : r.riskLevel === 'medium'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-emerald-500 text-slate-950'
                        }`}
                      >
                        {r.riskLevel === 'high'
                          ? `🔴 RỦI RO CAO · ${r.riskScore}/100`
                          : r.riskLevel === 'medium'
                          ? `🟡 CẦN XÁC NHẬN · ${r.riskScore}/100`
                          : `🟢 AN TOÀN · ${r.riskScore}/100`}
                      </span>
                    </div>

                    <ul className="space-y-1 text-xs text-slate-200">
                      {r.reasons.map((reason, i) => (
                        <li key={i}>{reason}</li>
                      ))}
                    </ul>

                    <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
                      <p className="font-bold text-emerald-300">🛡️ Khuyến nghị xử lý chuẩn luật Shopee:</p>
                      <ul className="mt-1 space-y-1 text-slate-300">
                        {r.actions.map((act, i) => (
                          <li key={i}>• {act}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(`chat-${idx}`, r.chatTemplate)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
                      >
                        {copiedId === `chat-${idx}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === `chat-${idx}` ? 'Đã chép mẫu chat!' : 'Chép Tin Xác Nhận Shopee Chat'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCamOrderSn(r.orderSn);
                          setCamBuyer(r.buyerUsername);
                          setTab('camera');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 text-xs font-extrabold text-slate-950 hover:brightness-110"
                      >
                        <Video className="h-3.5 w-3.5" /> Quay Video Chống Tráo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBlOrderSn(r.orderSn);
                          setBlUsername(r.buyerUsername);
                          setBlName(r.recipientName);
                          setBlPhone(r.phoneMasked);
                          setTab('blacklist');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" /> Đưa Vào Danh Sách Đen
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Live Incoming Alert Feed */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-200">
                Nhật Ký Radar Gần Đây
              </h2>
              <button
                type="button"
                onClick={loadDashboard}
                className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-white"
                title="Làm mới"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-4 max-h-[580px] space-y-2.5 overflow-y-auto pr-1">
              {(dash?.alerts || []).length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  Chưa có đơn hàng nào được quét. Dán đơn bên trái hoặc kết nối Extension banhang.shopee.vn để tự động báo động!
                </p>
              ) : (
                dash!.alerts.map((al) => (
                  <div
                    key={al.id}
                    className={`rounded-2xl border p-3.5 text-xs ${
                      al.risk_level === 'high'
                        ? 'border-rose-500/40 bg-rose-500/10'
                        : al.risk_level === 'medium'
                        ? 'border-amber-500/30 bg-amber-500/5'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-white">
                        {al.order_sn || (al.buyer_username ? `@${al.buyer_username}` : 'Quét nhanh')}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                          al.risk_level === 'high'
                            ? 'bg-rose-500 text-white'
                            : al.risk_level === 'medium'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {al.risk_score}/100
                      </span>
                    </div>
                    <p className="mt-1 text-slate-300">{al.reasons[0]}</p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500">
                      <span>{SOURCE_LABELS[al.source] || al.source}</span>
                      <span>
                        {al.cod_amount_vnd > 0 ? `${formatVnd(al.cod_amount_vnd)} · ` : ''}
                        {formatDateTime(al.created_at)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: ANTI-SWAP PACKING VIDEO RECORDER & SEAL ================= */}
      {tab === 'camera' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-black text-white">
                  🎥 Trạm Quay Video Đóng Gói Bằng Chứng Chống Tráo Hàng
                </h2>
                <p className="text-xs text-slate-400">
                  Tự động đóng dấu <strong>Giờ Thực (GMT+7) + Mã Đơn Shopee + Tên Shop</strong> chết cứng vào khung hình video — khiếu nại Shopee Trả Hàng/Hoàn Tiền thắng chắc 100%, lưu thẳng về máy không tốn bộ nhớ server!
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                value={camOrderSn}
                onChange={(e) => setCamOrderSn(e.target.value.toUpperCase())}
                placeholder="Mã đơn Shopee (261216...)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
              />
              <input
                value={camBuyer}
                onChange={(e) => setCamBuyer(e.target.value)}
                placeholder="Username khách (tuỳ chọn)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                value={camWeightNote}
                onChange={(e) => setCamWeightNote(e.target.value)}
                placeholder="Cân nặng (gram) / Số Serial..."
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>

            {camError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                {camError}
              </div>
            )}

            <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-black aspect-video flex items-center justify-center">
              <video ref={videoRef} muted playsInline className="hidden" />
              <canvas
                ref={canvasRef}
                className={`h-full w-full object-contain ${camActive ? 'block' : 'hidden'}`}
              />
              {!camActive && (
                <div className="p-6 text-center">
                  <Camera className="mx-auto h-10 w-10 text-slate-600" />
                  <p className="mt-2 text-xs text-slate-400">
                    Bấm "Mở Camera Đóng Hàng" để bắt đầu ghi hình có đóng dấu Mã Đơn &amp; Giờ Thực.
                  </p>
                </div>
              )}
              {recording && (
                <div className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1 text-xs font-black text-white shadow-lg">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                  REC {String(Math.floor(recSeconds / 60)).padStart(2, '0')}:{String(recSeconds % 60).padStart(2, '0')}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2.5">
              {!camActive ? (
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  <Camera className="h-4 w-4" /> Mở Camera Đóng Hàng
                </button>
              ) : (
                <>
                  {!recording ? (
                    <button
                      type="button"
                      onClick={startRecording}
                      className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-rose-500"
                    >
                      <Video className="h-4 w-4" /> Bắt Đầu Quay Video Bằng Chứng
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-extrabold text-slate-950"
                    >
                      <Square className="h-4 w-4 fill-current" /> Dừng &amp; Lưu Clip
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
                  >
                    Tắt Camera
                  </button>
                </>
              )}
            </div>

            {recordedUrl && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-emerald-300">
                    ✅ Video bằng chứng đã sẵn sàng ({recSeconds}s)
                  </p>
                  <a
                    href={recordedUrl}
                    download={`BangChung-Shopee-${(camOrderSn || 'DON').replace(/[^A-Z0-9_-]/g, '')}.webm`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    <Download className="h-3.5 w-3.5" /> Tải File Video Bằng Chứng (.webm)
                  </a>
                </div>
                <video src={recordedUrl} controls className="w-full max-h-64 rounded-xl bg-black" />
              </div>
            )}
          </div>

          {/* Printable Anti-Swap Warning Seal */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white">🏷️ Tem Niêm Phong Chống Tráo Hàng</h2>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:brightness-110"
              >
                <Printer className="h-3.5 w-3.5" /> In Tem Ngay
              </button>
            </div>
            <p className="text-xs text-slate-400">
              In và dán ngang nắp hộp đơn COD giá trị cao. Kẻ gian thấy tem có ghi mã đơn + xác nhận đã quay video đóng gói HD thường sẽ <strong>không dám tráo hàng khiếu nại giả</strong>!
            </p>

            <div className="print-sheet rounded-2xl border-4 border-dashed border-amber-400 bg-white p-5 text-slate-950">
              <div className="border-b-2 border-slate-900 pb-2 text-center">
                <p className="text-xs font-black uppercase tracking-widest text-rose-600">
                  ⚠️ NIÊM PHONG CHỐNG TRÁO HÀNG — CAMERA HD 24/7 ⚠️
                </p>
                <p className="mt-1 text-lg font-black uppercase">
                  {shopName || user?.name || 'CASHKIT SHOP'}
                </p>
              </div>
              <div className="my-3 space-y-1 text-xs font-bold">
                <p>MÃ ĐƠN SHOPEE: <span className="font-mono text-sm">{camOrderSn || '______________________'}</span></p>
                <p>Ghi chú kiểm kho: {camWeightNote}</p>
                <p>Ngày đóng gói: {new Date().toLocaleDateString('vi-VN')}</p>
              </div>
              <div className="rounded-xl bg-slate-950 p-3 text-center text-[11px] font-bold leading-relaxed text-amber-300">
                QUÝ KHÁCH VUI LÒNG QUAY VIDEO LIỀN MẠCH 6 MẶT HỘP KHI MỞ HÀNG.
                <br />
                GÓI HÀNG NÀY ĐÃ ĐƯỢC LƯU VIDEO ĐÓNG GÓI CÓ DẤU THỜI GIAN &amp; CÂN NẶNG TẠI KHO ĐỂ ĐỐI CHIẾU KHIẾU NẠI SHOPEE.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: BLACKLIST MANAGER ================= */}
      {tab === 'blacklist' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[0.95fr_1.05fr]">
          <form onSubmit={submitBlacklist} className="rounded-3xl border border-slate-800 bg-slate-900/75 p-6 space-y-4">
            <h2 className="text-base font-extrabold text-white">🚫 Báo Cáo Khách Bom Hàng / Tráo Hàng</h2>
            <p className="text-xs text-slate-400">
              SĐT đầy đủ sẽ được mã hóa bảo mật (cộng đồng chỉ thấy dạng <code className="text-emerald-300">091***678</code>). Nếu Shopee đã ẩn SĐT, cứ nhập <code className="text-amber-300">******78</code> kèm <strong>Username</strong> và <strong>Họ tên</strong> — hệ thống vẫn bắt trùng chuẩn xác!
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-300">Loại vi phạm</label>
                <select
                  value={blCategory}
                  onChange={(e) => setBlCategory(e.target.value as typeof blCategory)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-bold text-white"
                >
                  <option value="bom_hang">🚫 Bom hàng / Không nghe máy shipper COD</option>
                  <option value="trao_hang">🔴 Tráo hàng / Đổi hàng cũ trả về</option>
                  <option value="hoan_hang_rac">🚨 Hoàn hàng rỗng / Khiếu nại gian lận</option>
                  <option value="boom_ao">🤖 Nick ảo đặt phá đơn hàng loạt</option>
                </select>
              </div>
              <input
                value={blUsername}
                onChange={(e) => setBlUsername(e.target.value)}
                placeholder="Username Shopee (VD: user839201948)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              />
              <input
                value={blName}
                onChange={(e) => setBlName(e.target.value)}
                placeholder="Họ tên người nhận"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              />
              <input
                value={blPhone}
                onChange={(e) => setBlPhone(e.target.value)}
                placeholder="SĐT (09... hoặc ******78)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-mono text-white"
              />
              <input
                value={blProvince}
                onChange={(e) => setBlProvince(e.target.value)}
                placeholder="Tỉnh / Thành phố"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              />
              <input
                value={blOrderSn}
                onChange={(e) => setBlOrderSn(e.target.value.toUpperCase())}
                placeholder="Mã đơn hàng (VD: 261216...)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-mono text-white"
              />
              <input
                value={blAddress}
                onChange={(e) => setBlAddress(e.target.value)}
                placeholder="Khu vực / Địa chỉ ghi chú"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
              />
              <textarea
                rows={3}
                value={blNote}
                onChange={(e) => setBlNote(e.target.value)}
                placeholder="Mô tả bằng chứng (VD: Shipper gọi 3 lần tắt máy / Trả về hộp giấy rỗng không có sản phẩm)..."
                className="sm:col-span-2 rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-white"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={blShare}
                onChange={(e) => setBlShare(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              Chia sẻ ẩn danh vào Kho Lá Chắn Cộng Đồng Seller Shopee (bảo vệ shop khác)
            </label>

            <button
              type="submit"
              disabled={savingBl}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-600 py-3 text-xs font-extrabold text-white hover:bg-rose-500 disabled:opacity-60"
            >
              {savingBl ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />}
              Lưu Vào Danh Sách Đen
            </button>
          </form>

          <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-white">
                Danh Sách Đen Của Shop ({filteredBlacklist.length})
              </h2>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  value={blSearch}
                  onChange={(e) => setBlSearch(e.target.value)}
                  placeholder="Tìm @user, SĐT, mã đơn..."
                  className="rounded-xl border border-slate-700 bg-slate-950 py-2 pl-8 pr-3 text-xs text-white"
                />
              </div>
            </div>

            <div className="max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
              {filteredBlacklist.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Chưa có hồ sơ nào. Hãy thêm những khách từng bom/tráo hàng để Radar tự cảnh báo nếu họ đặt lại!
                </div>
              ) : (
                filteredBlacklist.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-extrabold text-rose-300">
                          {item.category_label}
                        </span>
                        {item.order_sn && (
                          <span className="font-mono text-[11px] text-amber-300">{item.order_sn}</span>
                        )}
                        {item.share_community && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            Cộng đồng
                          </span>
                        )}
                      </div>
                      <p className="font-bold text-white">
                        {[item.buyer_username ? `@${item.buyer_username}` : '', item.recipient_name, item.phone]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {item.evidence_note && <p className="text-slate-400">{item.evidence_note}</p>}
                      <p className="text-[10px] text-slate-500">{formatDateTime(item.created_at)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteBlacklist(item.id)}
                      className="rounded-lg border border-slate-800 p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: CONNECT WEB (banhang.shopee.vn) & APP (Shopee Seller Center) ================= */}
      {tab === 'connect' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Web banhang.shopee.vn Chrome/CocCoc Extension */}
            <div className="rounded-3xl border border-emerald-500/30 bg-slate-900/80 p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                    <Chrome className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-white">1. Liên Kết Web banhang.shopee.vn</h2>
                    <p className="text-xs text-emerald-300">Extension Chrome / Edge / Cốc Cốc (Tự động 100%)</p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-black text-emerald-300">
                  MIỄN PHÍ 100% · AUTO
                </span>
              </div>

              <p className="text-xs leading-relaxed text-slate-300">
                Extension được hệ thống CashKit <strong>đóng gói riêng kèm Token bảo mật của bạn</strong>. Khi bạn mở{' '}
                <code className="text-emerald-300">https://banhang.shopee.vn/portal/sale/order</code>, nhãn cảnh báo{' '}
                <strong>🟢 An toàn / 🟡 Cần xác nhận / 🔴 Bom &amp; Tráo hàng</strong> + nút <strong>Quay Video Đóng Gói</strong> sẽ tự động gắn ngay trên từng đơn!
              </p>

              <ol className="space-y-1.5 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-300">
                <li>1. Bấm nút bên dưới để tải file <code className="text-emerald-300">CashKit-Shopee-Shield-Extension.zip</code> và giải nén.</li>
                <li>2. Mở <code className="text-amber-300">chrome://extensions</code> (hoặc <code className="text-amber-300">coccoc://extensions</code>) → bật <strong>Chế độ nhà phát triển (Developer mode)</strong>.</li>
                <li>3. Bấm <strong>Tải tiện ích đã giải nén (Load unpacked)</strong> → chọn thư mục vừa giải nén.</li>
                <li>4. Mở lại <code className="text-emerald-300">banhang.shopee.vn</code> — xong! Tuyệt đối không đọc cookie hay mật khẩu Shopee.</li>
              </ol>

              <button
                type="button"
                onClick={() =>
                  downloadProtectedFile(
                    '/api/shield/integrations/chrome-extension.zip',
                    'CashKit-Shopee-Shield-Extension.zip'
                  )
                }
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 py-3 text-xs font-extrabold text-slate-950 hover:brightness-110"
              >
                <Download className="h-4 w-4" /> Tải Extension banhang.shopee.vn (.ZIP Đã Cài Sẵn Token)
              </button>
            </div>

            {/* Mobile App Shopee Seller Center (Android MacroDroid + iOS Shortcut) */}
            <div className="rounded-3xl border border-amber-500/30 bg-slate-900/80 p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
                    <Smartphone className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-white">2. Liên Kết App Shopee Seller Center</h2>
                    <p className="text-xs text-amber-300">Tự động bắt thông báo đơn mới trên Android &amp; iPhone</p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-black text-emerald-300">
                  MIỄN PHÍ 100% · AUTO
                </span>
              </div>

              <div className="space-y-3 text-xs text-slate-300">
                <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2">
                  <p className="font-extrabold text-emerald-300">🤖 Android (Tự động ngầm 24/7 qua MacroDroid):</p>
                  <p>
                    Bắt tự động mọi thông báo <em>"Bạn có đơn hàng mới..."</em> hoặc <em>"Yêu cầu Trả hàng/Hoàn tiền"</em> từ App <strong>Shopee Seller Center</strong>, đẩy ngay sang CashKit Shield và bắn còi báo động + Telegram về máy trong 2 giây!
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      downloadProtectedFile(
                        '/api/shield/integrations/macrodroid.macro',
                        'CashKit-Shopee-Seller-Android.macro'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:brightness-110"
                  >
                    <Download className="h-3.5 w-3.5" /> Tải Cấu Hình Android MacroDroid (.macro)
                  </button>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-1.5">
                  <p className="font-extrabold text-sky-300">🍎 iPhone / iOS (Phím Tắt Siri Shortcut 1-Chạm):</p>
                  <p>
                    Tạo Phím Tắt iOS gắn vào <strong>Chạm 2 lần mặt lưng iPhone</strong>: Lấy Bộ nhớ tạm → <em>Lấy Nội Dung Của URL (POST)</em> tới URL bên dưới kèm Header <code className="text-amber-300">X-Shield-Token</code> → Hiển thị Thông Báo trường <code className="text-emerald-300">summaryBanner</code>!
                  </p>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
                    <span className="truncate">{dash?.settings.mobile_ingest_url}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy('mob-url', dash?.settings.mobile_ingest_url || '')}
                      className="shrink-0 text-slate-300 hover:text-white"
                    >
                      {copiedId === 'mob-url' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Token & Telegram Auto-Push & Shopee Open API Webhook */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form onSubmit={saveSettings} className="rounded-3xl border border-slate-800 bg-slate-900/75 p-6 space-y-4">
              <h2 className="text-base font-black text-white">3. Cấu Hình Báo Động Điện Thoại (Telegram Bot Miễn Phí)</h2>
              <p className="text-xs text-slate-400">
                Nhắn <code className="text-sky-300">@BotFather</code> tạo Bot lấy Token &amp; nhắn <code className="text-sky-300">@userinfobot</code> lấy Chat ID. Mỗi khi có đơn vượt ngưỡng điểm rủi ro, CashKit bắn cảnh báo ngay về điện thoại bạn!
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Tên Shop Shopee</label>
                  <input
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Shopee Shop ID (tuỳ chọn)</label>
                  <input
                    value={shopeeShopId}
                    onChange={(e) => setShopeeShopId(e.target.value)}
                    placeholder="VD: 123456789"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Telegram Bot Token</label>
                  <input
                    value={tgBotToken}
                    onChange={(e) => setTgBotToken(e.target.value)}
                    placeholder="123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Telegram Chat ID</label>
                  <input
                    value={tgChatId}
                    onChange={(e) => setTgChatId(e.target.value)}
                    placeholder="VD: 987654321"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    Ngưỡng điểm báo động ({alertThreshold}/100)
                  </label>
                  <input
                    type="range"
                    min={20}
                    max={95}
                    value={alertThreshold}
                    onChange={(e) => setAlertThreshold(Number(e.target.value))}
                    className="mt-2 w-full accent-emerald-500"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={autoAlertTg}
                  onChange={(e) => setAutoAlertTg(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                Tự động gửi tin nhắn Telegram khi phát hiện đơn rủi ro ≥ {alertThreshold} điểm
              </label>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  {savingSettings ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  Lưu Cấu Hình
                </button>
                <button
                  type="button"
                  disabled={testingTg}
                  onClick={sendTelegramTest}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
                >
                  {testingTg ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  Bắn Tin Nhắn Cảnh Báo Thử
                </button>
              </div>
            </form>

            {/* Scoped Shield Token & Shopee Open Platform Webhook */}
            <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-6 space-y-4">
              <h2 className="text-base font-black text-white">4. Mã Kết Nối X-Shield-Token &amp; Shopee Open API</h2>
              <p className="text-xs text-slate-400">
                <code className="text-amber-300">X-Shield-Token</code> là khóa chuyên biệt chỉ có quyền quét đơn &amp; báo cáo bom hàng (tuyệt đối không lộ mật khẩu hay quyền rút tiền tài khoản của bạn).
              </p>

              <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-300">Token hiện tại:</span>
                  <span className="font-mono text-xs text-emerald-400">
                    {revealedToken || dash?.settings.shield_token_preview}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={rotateToken}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/20"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Tạo &amp; Hiện Token Mới
                  </button>
                  {revealedToken && (
                    <button
                      type="button"
                      onClick={() => handleCopy('shield-tok', revealedToken)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-bold text-white"
                    >
                      {copiedId === 'shield-tok' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      Chép Token
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <ShieldCheck className="h-4 w-4" /> Shopee Open Platform v2 Push Webhook (Cho Shop ERP/Partner):
                </p>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-2.5 py-2 font-mono text-[11px] text-slate-200">
                  <span className="truncate">{dash?.settings.webhook_url}</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('wh-url', dash?.settings.webhook_url || '')}
                    className="shrink-0 text-slate-400 hover:text-white"
                  >
                    {copiedId === 'wh-url' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Hỗ trợ Push Code 3 (Trạng thái đơn mới) &amp; Code 4 (Mã vận đơn). Gắn kèm header <code className="text-slate-300">X-Shield-Token</code>.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
