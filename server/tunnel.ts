import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createDatabase } from './db.ts';
import { createApp } from './app.ts';

function loadDotEnv(): void {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

async function ensureCloudflaredBinary(): Promise<string> {
  const isWin = process.platform === 'win32';
  const toolsDir = path.resolve(process.cwd(), 'tools');
  fs.mkdirSync(toolsDir, { recursive: true });
  const binPath = path.join(toolsDir, isWin ? 'cloudflared.exe' : 'cloudflared');

  if (fs.existsSync(binPath) && fs.statSync(binPath).size > 5_000_000) {
    return binPath;
  }

  const downloadUrl = isWin
    ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
    : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';

  console.log('⬇️  Đang tải Cloudflare Tunnel (cloudflared) để tạo link HTTPS miễn phí...');
  const res = await fetch(downloadUrl, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Không thể tải cloudflared (HTTP ${res.status})`);
  }
  const arrBuf = await res.arrayBuffer();
  fs.writeFileSync(binPath, Buffer.from(arrBuf));
  if (!isWin) {
    fs.chmodSync(binPath, 0o755);
  }
  console.log('✓ Đã tải xong cloudflared!');
  return binPath;
}

async function main() {
  loadDotEnv();
  const PORT = Number(process.env.PORT || 3456);
  const db = createDatabase();
  const app = createApp(db);

  await new Promise<void>((resolve) => {
    app.listen(PORT, '127.0.0.1', () => {
      console.log(`\n⚡ CashKit Studio đang chạy nội bộ tại: http://localhost:${PORT}`);
      console.log(`   - Chế độ DEMO_MODE: ${process.env.DEMO_MODE === 'false' ? 'TẮT (KIẾM TIỀN THẬT)' : 'BẬT'}`);
      console.log(`   - Ngân hàng nhận VietQR: VietinBank 100889091429 (TRAN THANH CONG)\n`);
      resolve();
    });
  });

  try {
    const binPath = await ensureCloudflaredBinary();
    const cf = spawn(
      binPath,
      ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let capturedUrl = '';
    const onChunk = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match && !capturedUrl) {
        capturedUrl = match[0];
        const infoText = [
          `LINK WEB CONG KHAI TREN INTERNET (Copy gui khach / dang Facebook ngay):`,
          ``,
          `Trang chu:          ${capturedUrl}`,
          `Bio-Store ban hang: ${capturedUrl}/u/cashkit`,
          `Hoa don VietQR mau: ${capturedUrl}/pay/INV-DEMO-01`,
          `Trang quan tri:     ${capturedUrl}/app/admin`,
          `SePay Webhook URL:  ${capturedUrl}/api/webhooks/bank`,
          ``,
          `Luu y: Link nay hoat dong mien phi 100% khi may tinh dang bat cua so nay.`,
          `De chay 24/7 ke ca khi tat may tinh, xem file DAY_LEN_GITHUB.bat + render.yaml!`,
        ].join('\n');

        fs.writeFileSync(path.resolve(process.cwd(), 'LINK_WEB_CONG_KHAI.txt'), infoText, 'utf8');
        console.log('====================================================================');
        console.log('🌍 WEB CỦA BẠN ĐÃ LÊN INTERNET CÔNG KHAI (HTTPS MIỄN PHÍ):');
        console.log(`   👉 Trang chủ:          ${capturedUrl}`);
        console.log(`   👉 Bio-Store bán hàng: ${capturedUrl}/u/cashkit`);
        console.log(`   👉 Quản trị Admin:     ${capturedUrl}/app/admin`);
        console.log('====================================================================\n');
      }
    };

    cf.stdout.on('data', onChunk);
    cf.stderr.on('data', onChunk);
    cf.on('exit', (code) => {
      console.log(`Cloudflare Tunnel kết thúc (code=${code}). Server nội bộ vẫn chạy tại http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('⚠️ Không mở được Cloudflare Tunnel:', (err as Error).message);
    console.log(`Server vẫn chạy ổn định tại http://localhost:${PORT}.`);
  }
}

main();
