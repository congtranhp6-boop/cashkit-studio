import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  BookmarkPlus,
  Crown,
  Download,
  FolderArchive,
  Image as ImageIcon,
  Layers,
  Loader2,
  Shield,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../lib/authContext';

interface UploadedImage {
  id: string;
  name: string;
  originalSize: number;
  img: HTMLImageElement;
  url: string;
}

interface StudioConfig {
  aspect: '1:1' | '9:16' | '16:9' | 'original';
  resolution: 1080 | 2048;
  bgPreset: string;
  padding: number;
  radius: number;
  shadow: boolean;
  frame: 'none' | 'browser' | 'sale_border';
  ribbonEnabled: boolean;
  ribbonText: string;
  ribbonColor: string;
  priceTag: string;
  watermarkMode: 'none' | 'corner' | 'tiled';
  watermarkText: string;
  watermarkOpacity: number;
  format: 'image/webp' | 'image/png' | 'image/jpeg';
  quality: number;
}

const DEFAULT_CONFIG: StudioConfig = {
  aspect: '1:1',
  resolution: 1080,
  bgPreset: 'emerald',
  padding: 10,
  radius: 28,
  shadow: true,
  frame: 'sale_border',
  ribbonEnabled: true,
  ribbonText: 'FLASH SALE -50% · FREESHIP',
  ribbonColor: '#ef4444',
  priceTag: 'CHỈ 149K',
  watermarkMode: 'tiled',
  watermarkText: 'CASHKIT STUDIO · FB.COM/THAIHOANG30',
  watermarkOpacity: 0.22,
  format: 'image/webp',
  quality: 0.88,
};

const BG_PRESETS: Record<string, { label: string; stops: [string, string] }> = {
  emerald: { label: 'Emerald Studio', stops: ['#064e3b', '#0f172a'] },
  sunset: { label: 'Shopee Cam Đỏ', stops: ['#ea580c', '#dc2626'] },
  royal: { label: 'Tím Luxury', stops: ['#4f46e5', '#7c3aed'] },
  gold: { label: 'Vàng Đen VIP', stops: ['#18181b', '#78350f'] },
  cleanWhite: { label: 'Trắng Sạch Sàn', stops: ['#ffffff', '#f1f5f9'] },
  sky: { label: 'Xanh Công Nghệ', stops: ['#0284c7', '#1e3a8a'] },
};

const FREE_BATCH_LIMIT = 3;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function renderToCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  cfg: StudioConfig,
  isPaidUser: boolean
) {
  const base: number = !isPaidUser && cfg.resolution > 1080 ? 1080 : cfg.resolution;
  let w: number = base;
  let h: number = base;
  if (cfg.aspect === '9:16') {
    w = base;
    h = Math.round((base * 16) / 9);
  } else if (cfg.aspect === '16:9') {
    w = Math.round((base * 16) / 9);
    h = base;
  } else if (cfg.aspect === 'original') {
    const scale = Math.min(1, base / Math.max(img.naturalWidth, img.naturalHeight));
    w = Math.max(300, Math.round(img.naturalWidth * scale));
    h = Math.max(300, Math.round(img.naturalHeight * scale));
  }

  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. Background gradient
  const preset = BG_PRESETS[cfg.bgPreset] || BG_PRESETS.emerald;
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, preset.stops[0]);
  grad.addColorStop(1, preset.stops[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative glow
  if (cfg.bgPreset !== 'cleanWhite') {
    const radial = ctx.createRadialGradient(w * 0.25, h * 0.2, 20, w * 0.25, h * 0.2, w * 0.7);
    radial.addColorStop(0, 'rgba(255,255,255,0.12)');
    radial.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, w, h);
  }

  // 2. Compute contained product image bounds
  const padPx = Math.round((Math.min(w, h) * cfg.padding) / 100);
  const topBarH = cfg.frame === 'browser' ? Math.round(w * 0.045) : 0;
  const availW = w - padPx * 2;
  const availH = h - padPx * 2 - topBarH;
  const ratio = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
  const drawW = Math.round(img.naturalWidth * ratio);
  const drawH = Math.round(img.naturalHeight * ratio);
  const x = Math.round((w - drawW) / 2);
  const y = Math.round((h - (drawH + topBarH)) / 2) + topBarH;

  // 3. Drop shadow + optional browser mockup frame
  ctx.save();
  if (cfg.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = Math.round(w * 0.045);
    ctx.shadowOffsetY = Math.round(w * 0.02);
  }

  const scaledRadius = Math.round((cfg.radius * w) / 1080);

  if (cfg.frame === 'browser') {
    const boxY = y - topBarH;
    const boxH = drawH + topBarH;
    drawRoundedRect(ctx, x, boxY, drawW, boxH, scaledRadius);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, x, boxY, drawW, boxH, scaledRadius);
    ctx.clip();
    // Browser header dots
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x, boxY, drawW, topBarH);
    const dotR = Math.max(4, Math.round(topBarH * 0.18));
    const dotY = boxY + Math.round(topBarH / 2);
    ['#ef4444', '#f59e0b', '#10b981'].forEach((c, idx) => {
      ctx.beginPath();
      ctx.arc(x + Math.round(topBarH * 0.6) + idx * dotR * 3.1, dotY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
    });
    ctx.drawImage(img, x, y, drawW, drawH);
    ctx.restore();
  } else {
    drawRoundedRect(ctx, x, y, drawW, drawH, scaledRadius);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, x, y, drawW, drawH, scaledRadius);
    ctx.clip();
    ctx.drawImage(img, x, y, drawW, drawH);
    ctx.restore();
  }

  // 4. E-Commerce Sale Border Frame
  if (cfg.frame === 'sale_border') {
    const borderW = Math.round(w * 0.022);
    ctx.save();
    ctx.strokeStyle = cfg.ribbonColor;
    ctx.lineWidth = borderW;
    ctx.strokeRect(borderW / 2, borderW / 2, w - borderW, h - borderW);
    ctx.restore();
  }

  // 5. Anti-Theft Watermark (Corner or Tiled Grid)
  if (cfg.watermarkMode !== 'none' && cfg.watermarkText.trim()) {
    ctx.save();
    ctx.globalAlpha = cfg.watermarkOpacity;
    const wmText = cfg.watermarkText.trim();
    if (cfg.watermarkMode === 'tiled') {
      const fontSize = Math.max(18, Math.round(w * 0.032));
      ctx.font = `800 ${fontSize}px Inter, sans-serif`;
      ctx.fillStyle = cfg.bgPreset === 'cleanWhite' ? '#0f172a' : '#ffffff';
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-Math.PI / 6);
      const stepX = Math.max(260, Math.round(ctx.measureText(wmText).width + w * 0.14));
      const stepY = Math.round(fontSize * 5.2);
      for (let ty = -h; ty <= h; ty += stepY) {
        for (let tx = -w; tx <= w; tx += stepX) {
          ctx.fillText(wmText, tx, ty);
        }
      }
    } else {
      const fontSize = Math.max(18, Math.round(w * 0.026));
      ctx.font = `700 ${fontSize}px Inter, sans-serif`;
      const tw = ctx.measureText(wmText).width;
      const boxPad = Math.round(fontSize * 0.55);
      const bx = w - tw - boxPad * 2 - Math.round(w * 0.035);
      const by = h - fontSize - boxPad * 2 - Math.round(h * 0.035);
      drawRoundedRect(ctx, bx, by, tw + boxPad * 2, fontSize + boxPad * 1.6, 12);
      ctx.fillStyle = 'rgba(15,23,42,0.85)';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(wmText, bx + boxPad, by + fontSize + boxPad * 0.45);
    }
    ctx.restore();
  }

  // 6. E-Commerce Conversion Ribbon & Price Pill
  if (cfg.ribbonEnabled && cfg.ribbonText.trim()) {
    ctx.save();
    const bannerH = Math.round(h * 0.082);
    ctx.fillStyle = cfg.ribbonColor;
    ctx.fillRect(0, h - bannerH, w, bannerH);

    const fontSize = Math.max(20, Math.round(bannerH * 0.44));
    ctx.font = `900 ${fontSize}px Inter, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(cfg.ribbonText.trim().toUpperCase(), Math.round(w * 0.04), h - bannerH / 2);

    if (cfg.priceTag.trim()) {
      const tag = cfg.priceTag.trim().toUpperCase();
      const tagFont = Math.max(20, Math.round(bannerH * 0.48));
      ctx.font = `900 ${tagFont}px Inter, sans-serif`;
      const tw = ctx.measureText(tag).width;
      const pw = tw + Math.round(w * 0.06);
      const ph = Math.round(bannerH * 0.72);
      const px = w - pw - Math.round(w * 0.035);
      const py = h - bannerH + Math.round((bannerH - ph) / 2);
      drawRoundedRect(ctx, px, py, pw, ph, ph / 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillText(tag, px + Math.round(w * 0.03), py + ph / 2 + 1);
    }
    ctx.restore();
  }
}

async function generateDemoProductImage(title: string, subtitle: string, accent: string): Promise<UploadedImage> {
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = 900;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 900, 900);

  // Stylized product mockup box
  const grad = ctx.createLinearGradient(120, 120, 780, 780);
  grad.addColorStop(0, accent);
  grad.addColorStop(1, '#0f172a');
  drawRoundedRect(ctx, 110, 110, 680, 680, 54);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.arc(640, 260, 180, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 62px Inter, sans-serif';
  ctx.fillText(title, 165, 420);
  ctx.font = '600 34px Inter, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(subtitle, 165, 485);
  ctx.fillStyle = '#facc15';
  ctx.font = '800 30px Inter, sans-serif';
  ctx.fillText('★ 4.9/5 · HÀNG CHÍNH HÃNG', 165, 575);

  const blob = await new Promise<Blob>((resolve) => c.toBlob((b) => resolve(b!), 'image/png'));
  const url = URL.createObjectURL(blob);
  const img = new Image();
  await new Promise<void>((resolve) => {
    img.onload = () => resolve();
    img.src = url;
  });
  return {
    id: `demo-${Math.random().toString(36).slice(2)}`,
    name: `${title.toLowerCase().replace(/\s+/g, '-')}.png`,
    originalSize: blob.size,
    img,
    url,
  };
}

export function StudioPage() {
  const { user, openUpgradeModal } = useAuth();
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [cfg, setCfg] = useState<StudioConfig>(DEFAULT_CONFIG);
  const [exporting, setExporting] = useState(false);
  const [outputBytes, setOutputBytes] = useState<number>(0);
  const [presets, setPresets] = useState<Array<{ id: number; name: string; config: StudioConfig }>>([]);
  const [presetName, setPresetName] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeImage = images[activeIdx] || null;

  useEffect(() => {
    apiFetch<{ presets: Array<{ id: number; name: string; config: StudioConfig }> }>('/api/studio/presets')
      .then((d) => setPresets(d.presets))
      .catch(() => {});
  }, []);

  const redrawPreview = useCallback(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !activeImage) return;
    renderToCanvas(canvas, activeImage.img, cfg, Boolean(user?.isPaid));
    canvas.toBlob(
      (blob) => {
        if (blob) setOutputBytes(blob.size);
      },
      cfg.format,
      cfg.quality
    );
  }, [activeImage, cfg, user?.isPaid]);

  useEffect(() => {
    redrawPreview();
  }, [redrawPreview]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!user?.isPaid && images.length + files.length > FREE_BATCH_LIMIT) {
      openUpgradeModal(
        `Gói Miễn Phí xử lý tối đa ${FREE_BATCH_LIMIT} ảnh mỗi lượt. Nâng cấp Pro/Lifetime để xử lý 50+ ảnh Shopee/TikTok cùng lúc và tải 1 file .ZIP!`
      );
      return;
    }

    const loaded: UploadedImage[] = [];
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject();
        img.src = url;
      }).catch(() => {});
      if (img.naturalWidth > 0) {
        loaded.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: file.name,
          originalSize: file.size,
          img,
          url,
        });
      }
    }
    setImages((prev) => [...prev, ...loaded]);
  };

  const loadDemoSamples = async () => {
    const demos = await Promise.all([
      generateDemoProductImage('TAI NGHE PRO', 'Chống ồn chủ động ANC 48dB', '#059669'),
      generateDemoProductImage('ĐÈN STUDIO', 'Livestream 150W Chuẩn Sáng', '#d97706'),
      generateDemoProductImage('MICRO KOL', 'Thu âm không dây lọc ồn AI', '#4f46e5'),
    ]);
    setImages(demos);
    setActiveIdx(0);
  };

  const handleResolutionChange = async (res: 1080 | 2048) => {
    if (res === 2048) {
      try {
        await apiFetch('/api/studio/pro-access');
      } catch (err) {
        if (err instanceof ApiError && err.code === 'PLAN_LIMIT_REACHED') {
          openUpgradeModal(err.message);
          return;
        }
        openUpgradeModal('Xuất ảnh độ phân giải siêu nét 2K/4K dành cho tài khoản Pro & Lifetime!');
        return;
      }
    }
    setCfg((c) => ({ ...c, resolution: res }));
  };

  const extFromMime = (mime: string) => (mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'webp');

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh.'));
      reader.readAsDataURL(blob);
    });

  const downloadSingle = () => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !activeImage) return;
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        const baseName = activeImage.name.replace(/\.[^.]+$/, '');
        a.href = URL.createObjectURL(blob);
        a.download = `${baseName}-cashkit.${extFromMime(cfg.format)}`;
        a.click();
      },
      cfg.format,
      cfg.quality
    );
  };

  const downloadBatchZip = async () => {
    if (images.length === 0) return;
    if (!user?.isPaid && images.length > FREE_BATCH_LIMIT) {
      openUpgradeModal('Xuất hàng loạt trên 3 ảnh thành file ZIP dành cho gói Pro / Lifetime!');
      return;
    }
    setExporting(true);
    setStatusMsg('');
    try {
      const offscreen = document.createElement('canvas');
      const ext = extFromMime(cfg.format);
      const filesPayload: Array<{ name: string; dataBase64: string }> = [];

      for (let i = 0; i < images.length; i++) {
        const item = images[i];
        renderToCanvas(offscreen, item.img, cfg, Boolean(user?.isPaid));
        const blob = await new Promise<Blob>((resolve) =>
          offscreen.toBlob((b) => resolve(b!), cfg.format, cfg.quality)
        );
        const baseName = item.name.replace(/\.[^.]+$/, '');
        const dataBase64 = await blobToBase64(blob);
        filesPayload.push({
          name: `${baseName}.${ext}`,
          dataBase64,
        });
      }

      const res = await fetch('/api/studio/batch-zip', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: filesPayload }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
        if (res.status === 402 || errData.code === 'PLAN_LIMIT_REACHED') {
          openUpgradeModal(
            errData.error || 'Tính năng xuất hàng loạt 2K / ZIP dành cho gói Pro / Lifetime!'
          );
          return;
        }
        setStatusMsg(`⚠️ ${errData.error || 'Không thể đóng gói file ZIP.'}`);
        return;
      }

      const zipBlob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(zipBlob);
      a.download = `cashkit-batch-${images.length}-anh.zip`;
      a.click();
      setStatusMsg(`✓ Đã xuất thành công ${images.length} ảnh vào file .ZIP (đóng gói an toàn trên server)!`);
    } finally {
      setExporting(false);
    }
  };

  const savePreset = async () => {
    if (!presetName.trim()) return;
    try {
      const res = await apiFetch<{ id: number; name: string; config: StudioConfig }>('/api/studio/presets', {
        method: 'POST',
        body: JSON.stringify({ name: presetName, config: cfg }),
      });
      setPresets((prev) => [res, ...prev]);
      setPresetName('');
      setStatusMsg(`✓ Đã lưu bộ nhận diện "${res.name}"!`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PLAN_LIMIT_REACHED') {
        openUpgradeModal(err.message);
      }
    }
  };

  const deletePreset = async (id: number) => {
    await apiFetch(`/api/studio/presets/${id}`, { method: 'DELETE' });
    setPresets((prev) => prev.filter((p) => p.id !== id));
  };

  const savedPct =
    activeImage && outputBytes > 0
      ? Math.round(((activeImage.originalSize - outputBytes) / Math.max(1, activeImage.originalSize)) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white">Studio Ảnh Shopee / TikTok & Watermark Hàng Loạt</h1>
          <p className="text-sm text-slate-400">
            Đóng khung Flash Sale, gắn Watermark chống đối thủ copy ảnh & nén WebP hàng loạt (xử lý 100% tại máy bạn).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={loadDemoSamples}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20"
          >
            <Sparkles className="h-4 w-4" /> Nạp 3 Ảnh Mẫu (Test Nhanh)
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-700"
          >
            <Upload className="h-4 w-4" /> Tải Ảnh Lên ({images.length}/{user?.isPaid ? '50' : FREE_BATCH_LIMIT})
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_370px]">
        {/* Left: Live Preview & Filmstrip */}
        <div className="space-y-4">
          <div className="flex min-h-[460px] flex-col items-center justify-center rounded-3xl border border-slate-800 bg-slate-900/60 p-6">
            {!activeImage ? (
              <div className="max-w-md text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                  <ImageIcon className="h-8 w-8" />
                </div>
                <h3 className="mt-4 text-lg font-bold text-white">Kéo thả ảnh sản phẩm hoặc thử 3 ảnh mẫu</h3>
                <p className="mt-2 text-xs text-slate-400">
                  Hỗ trợ PNG, JPG, WebP. Gói Free xử lý 3 ảnh/lượt; Pro/Lifetime xuất 50+ ảnh 2K thành file .ZIP trong 1 click!
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    <Upload className="h-4 w-4" /> Chọn Ảnh Từ Máy
                  </button>
                  <button
                    type="button"
                    onClick={loadDemoSamples}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-700"
                  >
                    <Sparkles className="h-4 w-4 text-amber-400" /> Dùng 3 Ảnh Mẫu Ngay
                  </button>
                </div>
              </div>
            ) : (
              <div className="w-full space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-slate-300">
                    {activeImage.name} · Gốc: {(activeImage.originalSize / 1024).toFixed(1)} KB → Xuất:{' '}
                    <strong className="text-emerald-400">{(outputBytes / 1024).toFixed(1)} KB</strong>
                    {savedPct > 0 && (
                      <span className="ml-1.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        Tiết kiệm {savedPct}%
                      </span>
                    )}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={downloadSingle}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 font-bold text-white hover:bg-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" /> Tải Ảnh Này
                    </button>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={downloadBatchZip}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 py-2 font-extrabold text-slate-950 hover:brightness-110 disabled:opacity-60"
                    >
                      {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderArchive className="h-3.5 w-3.5" />}
                      Xuất Tất Cả ({images.length} ảnh .ZIP)
                    </button>
                  </div>
                </div>

                {statusMsg && (
                  <p className="rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300">
                    {statusMsg}
                  </p>
                )}

                <div className="flex justify-center overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-3">
                  <canvas
                    ref={previewCanvasRef}
                    className="max-h-[460px] max-w-full rounded-xl object-contain shadow-2xl"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Batch Queue Strip */}
          {images.length > 0 && (
            <div className="flex items-center gap-3 overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
              {images.map((item, idx) => (
                <div
                  key={item.id}
                  onClick={() => setActiveIdx(idx)}
                  className={`relative h-20 w-20 shrink-0 cursor-pointer overflow-hidden rounded-xl border-2 transition ${
                    idx === activeIdx ? 'border-emerald-400' : 'border-slate-700 opacity-75 hover:opacity-100'
                  }`}
                >
                  <img src={item.url} alt={item.name} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setImages((prev) => prev.filter((_, i) => i !== idx));
                      setActiveIdx(0);
                    }}
                    className="absolute right-1 top-1 rounded-md bg-slate-950/80 p-1 text-rose-400 hover:bg-rose-500 hover:text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Studio Controls */}
        <div className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/70 p-5 text-xs">
          {/* Aspect & Quality */}
          <div>
            <p className="mb-2 flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-300">
              <Layers className="h-3.5 w-3.5 text-emerald-400" /> Kích Thước & Độ Phân Giải
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: '1:1', l: '1:1 Shopee' },
                { v: '9:16', l: '9:16 TikTok' },
                { v: '16:9', l: '16:9 HD' },
                { v: 'original', l: 'Tỉ lệ gốc' },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => setCfg((c) => ({ ...c, aspect: opt.v as StudioConfig['aspect'] }))}
                  className={`rounded-xl border py-2 font-bold ${
                    cfg.aspect === opt.v
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  {opt.l}
                </button>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleResolutionChange(1080)}
                className={`rounded-xl border py-1.5 font-bold ${
                  cfg.resolution === 1080 ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300' : 'border-slate-700 bg-slate-950 text-slate-400'
                }`}
              >
                Full HD (1080px)
              </button>
              <button
                type="button"
                onClick={() => handleResolutionChange(2048)}
                className={`inline-flex items-center justify-center gap-1 rounded-xl border py-1.5 font-bold ${
                  cfg.resolution === 2048 ? 'border-amber-400 bg-amber-500/15 text-amber-300' : 'border-slate-700 bg-slate-950 text-slate-400'
                }`}
              >
                <Crown className="h-3 w-3 text-amber-400" /> 2K Ultra (Pro)
              </button>
            </div>
          </div>

          {/* Background & Frame */}
          <div className="border-t border-slate-800 pt-4">
            <p className="mb-2 font-bold uppercase tracking-wider text-slate-300">Nền Studio & Khung Bán Hàng</p>
            <div className="grid grid-cols-3 gap-1.5">
              {Object.entries(BG_PRESETS).map(([k, p]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCfg((c) => ({ ...c, bgPreset: k }))}
                  className={`rounded-lg border p-1.5 text-[10px] font-bold ${
                    cfg.bgPreset === k ? 'border-emerald-400 ring-1 ring-emerald-400' : 'border-slate-700'
                  }`}
                  style={{ background: `linear-gradient(135deg, ${p.stops[0]}, ${p.stops[1]})`, color: k === 'cleanWhite' ? '#0f172a' : '#fff' }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {[
                { v: 'none', l: 'Không khung' },
                { v: 'sale_border', l: 'Viền Sale' },
                { v: 'browser', l: 'Khung macOS' },
              ].map((f) => (
                <button
                  key={f.v}
                  type="button"
                  onClick={() => setCfg((c) => ({ ...c, frame: f.v as StudioConfig['frame'] }))}
                  className={`rounded-lg border py-1.5 font-semibold ${
                    cfg.frame === f.v ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300' : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  {f.l}
                </button>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-slate-400">Lề nền ({cfg.padding}%)</span>
                <input
                  type="range"
                  min={0}
                  max={22}
                  value={cfg.padding}
                  onChange={(e) => setCfg((c) => ({ ...c, padding: Number(e.target.value) }))}
                  className="mt-1 w-full accent-emerald-500"
                />
              </label>
              <label className="block">
                <span className="text-slate-400">Bo góc ({cfg.radius}px)</span>
                <input
                  type="range"
                  min={0}
                  max={64}
                  value={cfg.radius}
                  onChange={(e) => setCfg((c) => ({ ...c, radius: Number(e.target.value) }))}
                  className="mt-1 w-full accent-emerald-500"
                />
              </label>
            </div>
          </div>

          {/* Sale Ribbon */}
          <div className="border-t border-slate-800 pt-4 space-y-2">
            <label className="flex items-center justify-between font-bold text-slate-200">
              <span>Dải Banner Flash Sale & Giá Sốc</span>
              <input
                type="checkbox"
                checked={cfg.ribbonEnabled}
                onChange={(e) => setCfg((c) => ({ ...c, ribbonEnabled: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>
            {cfg.ribbonEnabled && (
              <div className="space-y-2">
                <input
                  type="text"
                  value={cfg.ribbonText}
                  onChange={(e) => setCfg((c) => ({ ...c, ribbonText: e.target.value }))}
                  placeholder="FLASH SALE -50% · FREESHIP"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cfg.priceTag}
                    onChange={(e) => setCfg((c) => ({ ...c, priceTag: e.target.value }))}
                    placeholder="CHỈ 149K"
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                  />
                  <input
                    type="color"
                    value={cfg.ribbonColor}
                    onChange={(e) => setCfg((c) => ({ ...c, ribbonColor: e.target.value }))}
                    className="h-9 w-12 cursor-pointer rounded-xl border border-slate-700 bg-slate-950 p-1"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Anti-Theft Watermark */}
          <div className="border-t border-slate-800 pt-4 space-y-2">
            <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-300">
              <Shield className="h-3.5 w-3.5 text-amber-400" /> Watermark Chống Copy Ảnh
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { v: 'none', l: 'Tắt' },
                { v: 'corner', l: 'Góc phải' },
                { v: 'tiled', l: 'Lưới chéo' },
              ].map((m) => (
                <button
                  key={m.v}
                  type="button"
                  onClick={() => setCfg((c) => ({ ...c, watermarkMode: m.v as StudioConfig['watermarkMode'] }))}
                  className={`rounded-lg border py-1.5 font-semibold ${
                    cfg.watermarkMode === m.v ? 'border-amber-400 bg-amber-500/15 text-amber-300' : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  {m.l}
                </button>
              ))}
            </div>
            {cfg.watermarkMode !== 'none' && (
              <>
                <input
                  type="text"
                  value={cfg.watermarkText}
                  onChange={(e) => setCfg((c) => ({ ...c, watermarkText: e.target.value }))}
                  placeholder="Tên Shop · SĐT Zalo"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                />
                <label className="block">
                  <span className="text-slate-400">Độ rõ watermark ({Math.round(cfg.watermarkOpacity * 100)}%)</span>
                  <input
                    type="range"
                    min={0.08}
                    max={0.75}
                    step={0.02}
                    value={cfg.watermarkOpacity}
                    onChange={(e) => setCfg((c) => ({ ...c, watermarkOpacity: Number(e.target.value) }))}
                    className="mt-1 w-full accent-amber-400"
                  />
                </label>
              </>
            )}
          </div>

          {/* Compression Format */}
          <div className="border-t border-slate-800 pt-4 space-y-2">
            <p className="font-bold uppercase tracking-wider text-slate-300">Định Dạng & Nén Nhẹ</p>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { v: 'image/webp', l: 'WebP (Nhẹ)' },
                { v: 'image/jpeg', l: 'JPEG' },
                { v: 'image/png', l: 'PNG' },
              ].map((fmt) => (
                <button
                  key={fmt.v}
                  type="button"
                  onClick={() => setCfg((c) => ({ ...c, format: fmt.v as StudioConfig['format'] }))}
                  className={`rounded-lg border py-1.5 font-semibold ${
                    cfg.format === fmt.v ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300' : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  {fmt.l}
                </button>
              ))}
            </div>
          </div>

          {/* Saved Brand Presets (Pro) */}
          <div className="border-t border-slate-800 pt-4 space-y-2">
            <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-amber-300">
              <BookmarkPlus className="h-3.5 w-3.5" /> Lưu Bộ Nhận Diện (Pro)
            </p>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="VD: Khung Shopee 12.12"
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
              />
              <button
                type="button"
                onClick={savePreset}
                className="rounded-xl bg-amber-400 px-3 py-1.5 font-extrabold text-slate-950 hover:bg-amber-300"
              >
                Lưu
              </button>
            </div>
            {presets.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {presets.map((p) => (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => setCfg({ ...DEFAULT_CONFIG, ...p.config })}
                      className="font-semibold text-emerald-300 hover:underline"
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePreset(p.id)}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
