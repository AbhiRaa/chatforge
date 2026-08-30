import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { mountStaticAssets, type StaticAssetPaths } from '../static-assets.js';

describe('mountStaticAssets', () => {
  let tmpDir: string;
  let paths: StaticAssetPaths;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatforge-static-'));
    const widgetDistDir = path.join(tmpDir, 'widget-dist');
    const dashboardDistDir = path.join(tmpDir, 'dashboard-dist');
    fs.mkdirSync(widgetDistDir, { recursive: true });
    fs.mkdirSync(dashboardDistDir, { recursive: true });
    fs.writeFileSync(path.join(widgetDistDir, 'widget.js'), 'console.log("widget");');
    const widgetDevHtmlPath = path.join(tmpDir, 'dev.html');
    fs.writeFileSync(widgetDevHtmlPath, '<html>dev</html>');
    fs.writeFileSync(path.join(dashboardDistDir, 'index.html'), '<html>dashboard</html>');
    paths = { widgetDistDir, widgetDevHtmlPath, dashboardDistDir };
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves widget.js at /widget.js', async () => {
    const app = express();
    mountStaticAssets(app, paths);
    const res = await request(app).get('/widget.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain('console.log("widget")');
  });

  it('also serves widget.js at /dist/widget.js (dev.html loads it via a relative ./dist/ path)', async () => {
    const app = express();
    mountStaticAssets(app, paths);
    const res = await request(app).get('/dist/widget.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain('console.log("widget")');
  });

  it('marks widget.js as cross-origin loadable, overriding helmet\'s default same-origin CORP', async () => {
    // helmet() (applied upstream in app.ts) sets Cross-Origin-Resource-Policy:
    // same-origin by default, which blocks browsers (not curl — CORP is
    // browser-enforced) from loading widget.js via <script src> from any
    // embedding site. Simulate that upstream header here, since this test
    // app doesn't run helmet: mountStaticAssets must override it for the
    // widget bundle specifically, or the whole embed is silently broken in
    // real browsers while every server-side curl check looks fine.
    const app = express();
    app.use((_req, res, next) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      next();
    });
    mountStaticAssets(app, paths);
    const res = await request(app).get('/widget.js');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  it('does not relax Cross-Origin-Resource-Policy for the dashboard bundle', async () => {
    const app = express();
    app.use((_req, res, next) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      next();
    });
    mountStaticAssets(app, paths);
    const res = await request(app).get('/some/dashboard/route');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
  });

  it('serves dev.html at /dev.html', async () => {
    const app = express();
    mountStaticAssets(app, paths);
    const res = await request(app).get('/dev.html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('dev');
  });

  it('falls back to dashboard index.html for unmatched non-API routes (SPA routing)', async () => {
    const app = express();
    mountStaticAssets(app, paths);
    const res = await request(app).get('/some/dashboard/route');
    expect(res.status).toBe(200);
    expect(res.text).toContain('dashboard');
  });

  it('does not swallow unmatched /api/* routes with the dashboard fallback', async () => {
    const app = express();
    app.get('/api/known', (_req, res) => res.json({ ok: true }));
    mountStaticAssets(app, paths);
    const res = await request(app).get('/api/does-not-exist');
    // Falls through past the SPA catch-all to Express's default 404 —
    // must NOT be the dashboard HTML (status 200 + dashboard body).
    expect(res.text).not.toContain('dashboard');
  });
});
