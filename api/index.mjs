// Runs the existing BOOND server as a Vercel Function (demo mode).
// Vercel only allows writes to /tmp, so data here is temporary.
import http from 'node:http';

process.env.DATABASE_PATH ||= '/tmp/boond.db';
process.env.UPLOADS_DIR ||= '/tmp/uploads';
process.env.NODE_ENV ||= 'production';
process.env.COOKIE_SECURE ||= 'true';
if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
  process.env.PUBLIC_BASE_URL ||= `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
}

// Capture the server instead of letting it open a port.
let server;
const originalListen = http.Server.prototype.listen;
http.Server.prototype.listen = function () {
  server = this;
  return this;
};
await import('../server/index.mjs');
http.Server.prototype.listen = originalListen;

export default function handler(req, res) {
  return new Promise((resolve) => {
    res.on('close', resolve);
    server.emit('request', req, res);
  });
}
