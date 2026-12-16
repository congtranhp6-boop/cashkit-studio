import fs from 'node:fs';
import path from 'node:path';
import { createDatabase } from './db.ts';
import { createApp } from './app.ts';

// Lightweight .env loader (zero external dotenv dependency)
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

loadDotEnv();

const PORT = Number(process.env.PORT || 3456);
const db = createDatabase();
const app = createApp(db);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n⚡ CashKit Studio Server đang chạy trên cổng ${PORT} (DEMO_MODE=${process.env.DEMO_MODE === 'false' ? 'false' : 'true'})`);
  console.log(`   - Trang chủ:   http://localhost:${PORT}`);
  console.log(`   - Bio-Store:   http://localhost:${PORT}/u/cashkit`);
  console.log(`   - Hóa đơn QR:  http://localhost:${PORT}/pay/INV-DEMO-01\n`);
});
