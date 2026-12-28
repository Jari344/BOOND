// Runs the BOOND Node.js server as a Vercel Serverless Function.
// Note: Vercel only allows writes to /tmp, which is ephemeral and not shared across instances.
let handlerPromise = null;

async function loadHandler() {
  if (!handlerPromise) {
    handlerPromise = import('../server/index.mjs')
      .then((mod) => mod.handleRequest)
      .catch((err) => {
        handlerPromise = null;
        throw err;
      });
  }
  return handlerPromise;
}

export default async function handler(req, res) {
  try {
    const handleRequest = await loadHandler();
    await handleRequest(req, res);
  } catch (err) {
    console.error('[BOOND Vercel Handler Error]', err);
    if (!res.headersSent) {
      res.writeHead(500, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({
        error: 'Server initialization failed.',
        code: err?.code || 'INIT_ERROR',
        name: err?.name || 'Error',
        detail: String(err?.message || 'Unknown error').slice(0, 300),
      }));
    } else {
      res.end();
    }
  }
}
