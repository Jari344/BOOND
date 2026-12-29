/**
 * Uploads existing committed BOOND brand & product assets into Vercel Blob
 * and updates document DB URLs accordingly (requires BLOB_READ_WRITE_TOKEN).
 *
 * Safe & idempotent: prints a summary without mutating files on disk.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.mjs';
import { initDatabase } from '../db/client.mjs';
import { createRepositories } from '../repositories/index.mjs';
import { uploadImageAsset } from '../services/blob-storage.mjs';

async function main() {
  if (!config.blobReadWriteToken) {
    console.error('BLOB_READ_WRITE_TOKEN is required to upload brand/product assets to Vercel Blob.');
    process.exit(1);
  }

  const adapter = await initDatabase();
  const repos = await createRepositories(adapter);

  const assetDirs = [
    { dir: path.join(config.publicDir, 'assets', 'brand'), prefix: '/assets/brand/', folder: 'brand' },
    { dir: path.join(config.publicDir, 'assets', 'products'), prefix: '/assets/products/', folder: 'products' },
  ];

  const urlMap = new Map();
  for (const { dir, prefix, folder } of assetDirs) {
    if (!fs.existsSync(dir)) continue;
    const files = await fsp.readdir(dir);
    for (const file of files) {
      if (!/\.(png|jpe?g|webp|gif)$/i.test(file)) continue;
      const buf = await fsp.readFile(path.join(dir, file));
      const up = await uploadImageAsset({ buffer: buf, originalName: file, folder });
      await repos.media.create(up);
      urlMap.set(`${prefix}${file}`, up.url);
      console.log(`Uploaded ${prefix}${file} -> ${up.url}`);
    }
  }

  // Rewrite matching product & settings references to Vercel Blob URLs
  const products = await repos.adapter.find('products', {});
  for (const p of products) {
    const patch = {};
    if (urlMap.has(p.image_url)) patch.image_url = urlMap.get(p.image_url);
    if (urlMap.has(p.cutout_url)) patch.cutout_url = urlMap.get(p.cutout_url);
    if (Array.isArray(p.gallery)) {
      const nextGal = p.gallery.map((u) => urlMap.get(u) || u);
      if (JSON.stringify(nextGal) !== JSON.stringify(p.gallery)) patch.gallery = nextGal;
    }
    if (Object.keys(patch).length > 0) {
      await repos.products.update(p.id, patch);
    }
  }

  const bannerUrl = await repos.settings.get('banner_url');
  if (urlMap.has(bannerUrl)) await repos.settings.set('banner_url', urlMap.get(bannerUrl));
  const logoUrl = await repos.settings.get('logo_url');
  if (urlMap.has(logoUrl)) await repos.settings.set('logo_url', urlMap.get(logoUrl));

  console.log(`\nDone. Uploaded ${urlMap.size} assets to Vercel Blob and updated Document DB references.`);
  await adapter.close();
}

main().catch((err) => {
  console.error('Asset upload failed:', err);
  process.exit(1);
});
