import path from 'node:path';
import express, { type Express } from 'express';

export interface StaticAssetPaths {
  widgetDistDir: string;
  widgetDevHtmlPath: string;
  dashboardDistDir: string;
}

/**
 * `lib/` sits one level below `src/` (or the compiled `dist/`), which
 * itself sits one level below `packages/server/`, which sits one level
 * below `packages/`. Three `..` from here reaches `packages/`.
 */
export function defaultStaticAssetPaths(): StaticAssetPaths {
  const packagesDir = path.join(__dirname, '../../..');
  return {
    widgetDistDir: path.join(packagesDir, 'widget/dist'),
    widgetDevHtmlPath: path.join(packagesDir, 'widget/dev.html'),
    dashboardDistDir: path.join(packagesDir, 'dashboard/dist'),
  };
}

/**
 * Serves the widget + dashboard static builds directly from Express,
 * mirroring the URL layout `caddy/Caddyfile` uses in the multi-container
 * prod deploy (/widget.js, /dev.html, dashboard SPA fallback via
 * `try_files {path} /index.html`). Needed for single-container hosts
 * (e.g. Render) that don't run a separate Caddy reverse proxy.
 */
export function mountStaticAssets(app: Express, paths: StaticAssetPaths = defaultStaticAssetPaths()): void {
  app.use(express.static(paths.widgetDistDir));
  // dev.html (packages/widget/dev.html) loads the bundle via a relative
  // `./dist/widget.js` path — correct when dev.html is served straight off
  // disk (packages/widget/ as the serving root, where dist/ is a real
  // sibling), but not when dev.html and widget.js are served from
  // different locations, as they are here. Same latent gap exists in the
  // Caddy prod deploy's flattened /srv/widget — mounting the dist
  // contents under /dist/ too keeps dev.html's on-disk-relative path
  // working everywhere without editing dev.html per environment.
  app.use('/dist', express.static(paths.widgetDistDir));
  app.get('/dev.html', (_req, res) => res.sendFile(paths.widgetDevHtmlPath));
  app.use(express.static(paths.dashboardDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(paths.dashboardDistDir, 'index.html'));
  });
}
