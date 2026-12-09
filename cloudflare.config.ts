// Cloudflare Workers Static Assets configuration for the Cloudflare CLI (`cf`).
// Deploy after `npm run build` (which runs asset prep + the dist privacy gate):
//   npm run build && cf deploy ./dist
// Security & CDN headers live in public/_headers (copied into dist/_headers by Vite).
export default {
  worker: {
    name: 'gesture-space-explorer',
    compatibilityDate: '2026-12-09',
    assets: {
      htmlHandling: 'auto-trailing-slash',
      // Deep links use query strings on `/` (?base=..., ?lang=...). Return real 404s
      // for missing textures/WASM/GLB files instead of falling back to index.html.
      notFoundHandling: 'none',
    },
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true },
      traces: { enabled: true },
    },
  },
};
