import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import dotenv from 'dotenv';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { seedDatabase } from './src/server/seed.ts';
import { createApiRouter } from './src/server/routes.ts';
import { startRequeryWorker } from './src/server/vtu-router.ts';

dotenv.config();

async function bootstrap() {
  seedDatabase();
  startRequeryWorker();

  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);

  // Gzip/Brotli compression for low-bandwidth 3G/4G Nigerian mobile optimization
  app.use(compression());

  // Security headers compatible with iframe preview and Vite dev scripts
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  // Capture raw JSON buffer for HMAC-SHA512 webhook signature verification
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  app.use('/api/v1', createApiRouter());

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist/index.html'));

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve('dist'), { maxAge: '7d' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  }

  // Global error guard preventing unhandled rejections from crashing the server
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled server error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error. Please try again.' });
    }
  });

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`ABU datasub server running on http://0.0.0.0:${port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap ABU datasub server:', err);
  process.exit(1);
});
