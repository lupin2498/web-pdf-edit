// The content security policy of a page that loads nothing from elsewhere:
// the editor without ad or analytics code, the payment pages, the admin
// page. The server sends it as a header (server/app.mjs). The static export,
// whose host sets no headers, writes it into the page
// (src/site/build-site.mjs).
export const STRICT_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];
