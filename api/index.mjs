// Runs BOOND on Vercel and keeps its SQLite database and uploads in a private Blob store.
import fs from 'node:fs';
import path from 'node:path';
import { get, put } from '@vercel/blob';

const TMP = process.env.BOOND_TMP || '/tmp';
process.env.DATABASE_PATH = path.join(TMP, 'boond.db');
process.env.UPLOADS_DIR = path.join(TMP, 'uploads');

const DB_KEY = 'db/boond.db';
const REMOTE = path.join(TMP, 'remote.db');
const SNAPSHOT = path.join(TMP, 'snapshot.db');

let app;
let etag; // version of the Blob database that this instance holds
let queue = Promise.resolve();

async function loadApp() {
  if (!app) {
    const server = await import('../server/index.mjs');
    const database = await import('../server/db.mjs');
    app = { handle: server.handleRequest, db: database.db, uploads: database.activeUploadsDir };
  }
  return app;
}

async function download(key, target, options = {}) {
  const found = await get(key, { access: 'private', useCache: false, ...options });
  if (!found || found.statusCode !== 200) return found;
  fs.writeFileSync(target, Buffer.from(await new Response(found.stream).arrayBuffer()));
  return found;
}

// Copy the Blob database into the already open local database.
function restore(db) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.prepare('ATTACH DATABASE ? AS remote').run(REMOTE);
  try {
    db.exec('BEGIN');
    const tables = db.prepare("SELECT name FROM remote.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
    for (const { name } of tables) {
      const columns = (schema) => db.prepare(`PRAGMA ${schema}.table_info("${name}")`).all().map((c) => c.name);
      const source = columns('remote');
      const shared = columns('main').filter((c) => source.includes(c)).map((c) => `"${c}"`).join(',');
      if (!shared) continue;
      db.exec(`DELETE FROM main."${name}"`);
      db.exec(`INSERT INTO main."${name}" (${shared}) SELECT ${shared} FROM remote."${name}"`);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('DETACH DATABASE remote');
    db.exec('PRAGMA foreign_keys = ON');
  }
}

async function save(db) {
  fs.rmSync(SNAPSHOT, { force: true });
  db.prepare('VACUUM INTO ?').run(SNAPSHOT);
  const saved = await put(DB_KEY, fs.readFileSync(SNAPSHOT), {
    access: 'private',
    contentType: 'application/octet-stream',
    // ifMatch stops one instance from overwriting another instance's newer data.
    ...(etag ? { ifMatch: etag, allowOverwrite: true } : {}),
  });
  etag = saved.etag;
}

async function pull(db) {
  const found = await download(DB_KEY, REMOTE, etag ? { ifNoneMatch: etag } : {});
  if (!found) {
    etag = undefined;
    await save(db); // first run: store the seeded database
  } else if (found.statusCode === 200) {
    restore(db);
    etag = found.blob.etag;
  }
}

const changes = (db) => db.prepare('SELECT total_changes() AS n').get().n;
const listUploads = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

async function serve(req, res) {
  const { handle, db, uploads } = await loadApp();
  await pull(db);

  const { pathname } = new URL(req.url, 'http://local');
  if (pathname.startsWith('/uploads/')) {
    const name = path.basename(pathname);
    const file = path.join(uploads, name);
    if (name && !fs.existsSync(file)) await download(`uploads/${name}`, file);
  }

  const before = changes(db);
  const filesBefore = new Set(listUploads(uploads));

  // Hold the response until the changes are safely stored.
  const end = res.end.bind(res);
  let finish;
  const ended = new Promise((resolve) => { finish = resolve; });
  res.end = (...args) => { finish(args); return res; };
  handle(req, res);
  const args = await ended;

  try {
    for (const name of listUploads(uploads)) {
      if (filesBefore.has(name)) continue;
      await put(`uploads/${name}`, fs.readFileSync(path.join(uploads, name)), { access: 'private', allowOverwrite: true });
    }
    if (changes(db) !== before) await save(db);
  } catch (err) {
    etag = undefined; // reload from Blob on the next request
    console.error('[BOOND Blob save failed]', err);
    res.destroy();
    return;
  }
  end(...args);
}

export default function handler(req, res) {
  const run = queue.then(() => serve(req, res)).catch((err) => {
    etag = undefined;
    console.error('[BOOND Vercel Handler Error]', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Server error. Please try again.' }));
    } else {
      res.destroy();
    }
  });
  queue = run;
  return run;
}
