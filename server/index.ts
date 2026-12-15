/**
 * Local Express 5 Development Server (`port 3001`).
 * Delegates all `/api/*` traffic to the pure-TS isomorphic router (`dispatchDemoApi`)
 * and streams `Uint8Array` binaries (PNG thumbnails, HUD cards, XLSX workbooks).
 */

import cors from 'cors';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDemoRouter,
  dispatchDemoApi,
  type DemoApiResponse,
  type DemoRouterInstance,
} from './demo-engine/router';

export interface ExpressServerAppOptions {
  instance?: DemoRouterInstance;
}

export function createApp(options?: ExpressServerAppOptions): express.Express {
  const app = express();
  const dispatcher = options?.instance ? options.instance.dispatch : dispatchDemoApi;

  app.use(cors());
  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));

  app.use('/api', async (req: Request, res: Response) => {
    try {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers[k.toLowerCase()] = v;
        else if (Array.isArray(v) && v.length > 0) headers[k.toLowerCase()] = v.join(',');
      }

      const demoResponse: DemoApiResponse = await dispatcher({
        method: req.method,
        url: req.originalUrl || `/api${req.url}`,
        data: req.body,
        headers,
      });

      res.status(demoResponse.status);
      for (const [headerKey, headerVal] of Object.entries(demoResponse.headers)) {
        if (headerVal !== undefined && headerVal !== '') {
          res.setHeader(headerKey, headerVal);
        }
      }

      if (demoResponse.data instanceof Uint8Array) {
        res.send(Buffer.from(demoResponse.data));
        return;
      }

      if (typeof demoResponse.data === 'string') {
        res.send(demoResponse.data);
        return;
      }

      res.json(demoResponse.data ?? null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Internal server error';
      res.status(500).json({ code: 'INTERNAL_ERROR', message });
    }
  });

  return app;
}

export { createDemoRouter, dispatchDemoApi };

function isDirectEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const selfPath = fileURLToPath(import.meta.url);
  if (process.platform === 'win32') {
    return path.resolve(entry).toLowerCase() === path.resolve(selfPath).toLowerCase();
  }
  return path.resolve(entry) === path.resolve(selfPath);
}

if (isDirectEntrypoint()) {
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST || '127.0.0.1';
  const app = createApp();
  app.listen(port, host, () => {
    process.stdout.write(
      `[opsgrid-server] Express 5 listening on http://${host}:${port} (isomorphic demo-engine ready)\n`,
    );
  });
}
