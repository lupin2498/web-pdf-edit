// A host that only serves files, the way GitHub Pages serves a project site
// (https://<user>.github.io/<name>/): the files of a directory below a path,
// index.html for a directory, a redirect when the last slash of a directory
// is missing, the site's 404.html for what is not there, and nothing at all
// outside that path. It has no API, sets no policy headers, and tells
// browsers to keep everything for ten minutes.
//
// Every request is noted with its answer (host.requests: method, path,
// search, status), so a test can say what the pages asked for. pause() makes the host unreachable and resume() brings it back
// at the same address.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

export async function startStaticHost(dir, base = '/') {
  const requests = [];
  const send = (res, status, file, headers = {}) => {
    const body = fs.readFileSync(file);
    res.writeHead(status, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'max-age=600', ...headers });
    res.end(body);
  };
  const handle = (req, res) => {
    const url = new URL(req.url, 'http://host');
    const noted = { method: req.method, path: url.pathname, search: url.search, status: 0 };
    requests.push(noted);
    res.on('finish', () => (noted.status = res.statusCode));
    const missing = () => {
      const page = path.join(dir, '404.html');
      // (outside the site there is nobody's 404 page)
      if (url.pathname.startsWith(base) && fs.existsSync(page)) return send(res, 404, page);
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain' });
      return res.end('Method not allowed');
    }
    if (url.pathname === base.slice(0, -1) && base !== '/') {
      res.writeHead(301, { Location: base + url.search });
      return res.end();
    }
    if (!url.pathname.startsWith(base)) return missing();
    let rel;
    try {
      rel = decodeURIComponent(url.pathname.slice(base.length));
    } catch {
      return missing();
    }
    if (rel.split('/').includes('..')) return missing();
    const file = path.join(dir, rel);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      if (!url.pathname.endsWith('/')) {
        res.writeHead(301, { Location: `${url.pathname}/${url.search}` });
        return res.end();
      }
      const index = path.join(file, 'index.html');
      return fs.existsSync(index) ? send(res, 200, index) : missing();
    }
    if (fs.existsSync(file)) return send(res, 200, file);
    return missing();
  };
  let server = null;
  let port = 0;
  const listen = async () => {
    if (server) return;
    const s = http.createServer(handle);
    await new Promise((resolve, reject) => {
      s.once('error', reject);
      s.listen(port, '127.0.0.1', resolve);
    });
    server = s;
    port = s.address().port;
  };
  const unlisten = async () => {
    if (!server) return;
    const s = server;
    server = null;
    s.closeAllConnections?.();
    await new Promise((r) => s.close(r));
  };
  await listen();
  return {
    origin: `http://127.0.0.1:${port}`,
    // The address of the site without its last slash, like the `url` of the
    // server of the other tests: launchApp({ server: host }) loads url + '/app/'.
    url: `http://127.0.0.1:${port}${base.slice(0, -1)}`,
    base,
    requests,
    pause: unlisten,
    resume: listen,
    close: unlisten,
    // (launchApp hands out the billing of a server; a file host has none)
    app: { billing: null },
  };
}
