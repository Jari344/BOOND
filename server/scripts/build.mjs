/**
 * BOOND Production Verification & Build Script
 * Checks every ES module syntax, ensures zero runtime SQLite imports, verifies public asset integrity,
 * and writes a production manifest in ./dist/build-manifest.json.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'dist') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, exts, out);
    else if (exts.some((e) => ent.name.endsWith(e))) out.push(full);
  }
  return out;
}

const serverFiles = walk(path.join(ROOT, 'server'), ['.mjs', '.js']);
const apiFiles = walk(path.join(ROOT, 'api'), ['.mjs', '.js']);
const clientJsFiles = walk(path.join(ROOT, 'public', 'js'), ['.js', '.mjs']);
const cssFiles = walk(path.join(ROOT, 'public', 'css'), ['.css']);
const allJs = [...serverFiles, ...apiFiles, ...clientJsFiles];

// 1. Verify syntax of every JS/MJS file via Node parser
for (const file of allJs) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
}

// 2. Verify zero runtime imports of node:sqlite outside migration script
const sqliteImportPattern = /from\s+['"]node:sqlite['"]|import\s*\(\s*['"]node:sqlite['"]\s*\)|\bnew\s+DatabaseSync\b/;
const runtimeServerFiles = [...serverFiles, ...apiFiles].filter((f) => !f.includes('scripts' + path.sep + 'migrate-sqlite-to-docdb.mjs'));
for (const file of runtimeServerFiles) {
  const src = fs.readFileSync(file, 'utf8');
  if (sqliteImportPattern.test(src)) {
    throw new Error(`Runtime SQLite dependency found in ${path.relative(ROOT, file)}!`);
  }
}

// 3. Verify BLOB_READ_WRITE_TOKEN & MONGODB_URI never appear in frontend code
for (const file of [...clientJsFiles, ...cssFiles, path.join(ROOT, 'public', 'index.html')]) {
  const src = fs.readFileSync(file, 'utf8');
  if (/BLOB_READ_WRITE_TOKEN|MONGODB_URI|PAYMENT_WEBHOOK_SECRET|SESSION_SECRET/.test(src)) {
    throw new Error(`Secret env var name leaked into frontend file ${path.relative(ROOT, file)}!`);
  }
}

// 4. Verify index.html links all required stylesheets
const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
for (const css of ['/css/tokens.css', '/css/main.css', '/css/interactions.css', '/css/admin.css']) {
  if (!html.includes(css)) {
    throw new Error(`public/index.html is missing stylesheet link: ${css}`);
  }
}

// 5. Compute asset summary & write dist/build-manifest.json
const distDir = path.join(ROOT, 'dist');
await fsp.mkdir(distDir, { recursive: true });
const assets = walk(path.join(ROOT, 'public', 'assets'), ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const manifest = {
  built_at: new Date().toISOString(),
  node_version: process.version,
  modules_checked: allJs.length,
  stylesheets: cssFiles.map((f) => '/' + path.relative(path.join(ROOT, 'public'), f).replaceAll('\\', '/')),
  assets_count: assets.length,
  total_css_bytes: cssFiles.reduce((s, f) => s + fs.statSync(f).size, 0),
  total_client_js_bytes: clientJsFiles.reduce((s, f) => s + fs.statSync(f).size, 0),
  runtime_sqlite_free: true,
  frontend_secret_free: true,
};
await fsp.writeFile(path.join(distDir, 'build-manifest.json'), JSON.stringify(manifest, null, 2));
console.log('✓ Build verification passed:', JSON.stringify(manifest, null, 2));
