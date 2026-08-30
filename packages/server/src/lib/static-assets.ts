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
  // helmet() (applied upstream in app.ts) sets Cross-Origin-Resource-Policy:
  // same-origin by default on every response. That's invisible to curl
  // (CORP is enforced by the browser, not the HTTP client) but silently
  // blocks the browser from loading widget.js via <script src> from any
  // embedding site — the entire point of the widget bundle. The Caddy prod
  // deploy never hit this: Caddy serves /widget.js straight from disk,
  // bypassing the Express/helmet stack entirely. Routing it through Express
  // here means explicitly re-opening the policy for just this bundle.
  //
  // Using express.static's own `setHeaders` (rather than a preceding
  // middleware) matters: `setHeaders` only fires when a file is actually
  // about to be served, so it can't leak onto unrelated requests that pass
  // through this app.use() call without matching a file here (e.g. the
  // dashboard SPA fallback further down the chain) — a plain middleware
  // ahead of express.static would set the header unconditionally for every
  // request reaching this point, match or not.
  const widgetStaticOptions = {
    setHeaders: (res: express.Response) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  };
  app.use(express.static(paths.widgetDistDir, widgetStaticOptions));
  // dev.html (packages/widget/dev.html) loads the bundle via a relative
  // `./dist/widget.js` path — correct when dev.html is served straight off
  // disk (packages/widget/ as the serving root, where dist/ is a real
  // sibling), but not when dev.html and widget.js are served from
  // different locations, as they are here. Same latent gap exists in the
  // Caddy prod deploy's flattened /srv/widget — mounting the dist
  // contents under /dist/ too keeps dev.html's on-disk-relative path
  // working everywhere without editing dev.html per environment.
  app.use('/dist', express.static(paths.widgetDistDir, widgetStaticOptions));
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
