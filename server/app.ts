import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { attachUser } from './auth.ts';
import { securityHeadersMiddleware, sanitizeJsonBodyMiddleware } from './security.ts';
import { createAuthRouter } from './routes/authRoutes.ts';
import { createBillingRouter } from './routes/billingRoutes.ts';
import { createInvoiceRouter } from './routes/invoiceRoutes.ts';
import { createStoreRouter, createRedirectHandler } from './routes/storeRoutes.ts';
import { createCopyAndStudioRouter } from './routes/copyRoutes.ts';
import { createAffiliateRouter } from './routes/affiliateRoutes.ts';
import { createShieldRouter } from './routes/shieldRoutes.ts';
import { createAdminRouter } from './routes/adminRoutes.ts';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function injectSeoMeta(html: string, title: string, description: string): string {
  const safeTitle = escapeHtml(title);
  const safeDesc = escapeHtml(description);
  return html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(
      /<meta\s+name="description"[\s\S]*?\/>/i,
      `<meta name="description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+property="og:title"[\s\S]*?\/>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta\s+property="og:description"[\s\S]*?\/>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    );
}

export function createApp(db: DatabaseSync): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', process.env.NODE_ENV === 'production' ? 2 : 1);
  app.use(securityHeadersMiddleware);
  app.use('/api/studio/batch-zip', express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '512kb' }));
  app.use(sanitizeJsonBodyMiddleware);
  app.use(attachUser(db));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'cashkit-studio', timestamp: Date.now() });
  });

  // Mount API routes
  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createBillingRouter(db));
  app.use('/api', createInvoiceRouter(db));
  app.use('/api', createStoreRouter(db));
  app.use('/api', createCopyAndStudioRouter(db));
  app.use('/api', createAffiliateRouter(db));
  app.use('/api', createShieldRouter(db));
  app.use('/api/admin', createAdminRouter(db));

  // Public Short Link Click Tracker & 302 Redirect
  app.get('/r/:code', createRedirectHandler(db));

  // Production Static + Dynamic Server-Side OpenGraph/SEO Injection
  const distDir = path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');

  if (fs.existsSync(indexHtmlPath)) {
    const baseHtml = fs.readFileSync(indexHtmlPath, 'utf8');

    app.get('/u/:handle', (req, res) => {
      const handle = (req.params.handle || '').trim().toLowerCase();
      const store = db
        .prepare('SELECT display_name, headline, bio FROM store_profiles WHERE LOWER(handle) = ?')
        .get(handle) as { display_name: string; headline: string; bio: string } | undefined;

      if (store) {
        const html = injectSeoMeta(
          baseHtml,
          `${store.display_name} — ${store.headline || 'Bio-Store & Sản Phẩm Số'} | CashKit`,
          store.bio || store.headline || 'Khám phá sản phẩm số & ưu đãi độc quyền.'
        );
        res.type('html').send(html);
        return;
      }
      res.type('html').send(baseHtml);
    });

    app.get('/pay/:slug', (req, res) => {
      const slug = (req.params.slug || '').trim();
      const inv = db
        .prepare('SELECT title, client_name, total_vnd, invoice_number FROM invoices WHERE UPPER(slug) = UPPER(?)')
        .get(slug) as
        | { title: string; client_name: string; total_vnd: number; invoice_number: string }
        | undefined;

      if (inv) {
        const formatted = `${Number(inv.total_vnd).toLocaleString('vi-VN')}đ`;
        const html = injectSeoMeta(
          baseHtml,
          `Thanh Toán ${inv.invoice_number} (${formatted}) — ${inv.title}`,
          `Hóa đơn VietQR dành cho ${inv.client_name}. Tổng thanh toán: ${formatted}. Quét mã thanh toán nhanh trong 5 giây.`
        );
        res.type('html').send(html);
        return;
      }
      res.type('html').send(baseHtml);
    });

    app.use(express.static(distDir, { index: false }));

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.type('html').send(baseHtml);
    });
  }

  // API 404 & Error fallback
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const e = err as { status?: number; statusCode?: number; type?: string };
    if (
      e?.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && (e?.status === 400 || e?.statusCode === 400))
    ) {
      res.status(400).json({ error: 'Dữ liệu JSON gửi lên không hợp lệ.' });
      return;
    }
    if (e?.type === 'entity.too.large' || e?.status === 413 || e?.statusCode === 413) {
      res.status(413).json({ error: 'Dữ liệu gửi lên vượt quá giới hạn dung lượng (512KB).' });
      return;
    }
    console.error('[CashKit Error]', err);
    res.status(500).json({ error: 'Đã xảy ra lỗi hệ thống nội bộ.' });
  });

  return app;
}
