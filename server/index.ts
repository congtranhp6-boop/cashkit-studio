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

app.listen(PORT, () => {
  console.log(`\n⚡ CashKit Studio Server đang chạy tại: http://localhost:${PORT}`);
  console.log(`   - Admin Demo:  admin@cashkit.vn / Admin@123456`);
  console.log(`   - Seller Demo: seller@cashkit.vn / Seller@123456`);
  console.log(`   - Demo Store:  http://localhost:${PORT}/u/cashkit`);
  console.log(`   - Demo VietQR: http://localhost:${PORT}/pay/INV-DEMO-01\n`);
});
