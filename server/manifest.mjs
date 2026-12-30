// The manifest of the installable app (PWA). Used by the server, which
// answers /manifest.webmanifest with it, and by the static export
// (scripts/export-static.mjs), which writes it to a file.

/**
 * @param {object} o
 * @param {string} o.siteName  the name under which the app is installed
 * @param {string} [o.base]    path of the site: "/" on its own domain,
 *                             "/name/" for a site below the root of its host
 */
export function webManifest({ siteName, base = '/' }) {
  return {
    // What makes two installs the same app: never change it.
    id: `${base}app/`,
    name: siteName,
    short_name: siteName.slice(0, 12),
    description: 'Chỉnh sửa, chú thích, sắp xếp, gộp và chuyển đổi PDF. Tệp không rời khỏi thiết bị của bạn.',
    lang: 'vi',
    dir: 'ltr',
    // It opens the editor; the other pages of the site stay inside its window.
    start_url: `${base}app/`,
    scope: base,
    display: 'standalone',
    background_color: '#f3f4f8',
    theme_color: '#151d33',
    categories: ['productivity', 'utilities'],
    icons: [
      { src: `${base}icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${base}icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      // Android cuts its own shape out of these: the background fills the
      // square and the drawing stays inside the safe zone.
      { src: `${base}icon-maskable-192.png`, sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: `${base}icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: `${base}favicon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    // "Open with" on a computer: the file goes to the window that is
    // already open (a new tab of the editor) instead of a second window.
    file_handlers: [{ action: `${base}app/`, accept: { 'application/pdf': ['.pdf'] } }],
    launch_handler: { client_mode: ['focus-existing', 'auto'] },
  };
}
