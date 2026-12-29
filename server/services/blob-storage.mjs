/**
 * BOOND Vercel Blob Media Storage Service
 * ---------------------------------------
 * Strictly server-side media handler for product images, galleries, cutouts, and banners.
 * NEVER exposes BLOB_READ_WRITE_TOKEN to frontend code.
 *
 * Production (BLOB_READ_WRITE_TOKEN set):
 *   - Uses Vercel Blob REST API (`PUT https://blob.vercel-storage.com/:pathname` and `POST /delete`)
 *     with optional dynamic `@vercel/blob` SDK support if installed.
 * Local dev / offline tests (token unset outside Vercel):
 *   - Stores validated media in UPLOADS_DIR and serves via `/uploads/:filename`.
 * Vercel serverless without BLOB_READ_WRITE_TOKEN:
 *   - Fails loudly with HTTP 503 instead of silently dropping files into ephemeral /tmp.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.mjs';
import { detectImageType } from '../validators.mjs';

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
export const ALLOWED_FOLDERS = new Set(['products', 'banners', 'brand', 'cutouts', 'gallery']);

function sanitizeFolder(folder = 'products') {
  const f = String(folder || 'products').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return ALLOWED_FOLDERS.has(f) ? f : 'products';
}

function sanitizeBaseName(originalName = 'image') {
  const base = path.basename(String(originalName || 'image'), path.extname(String(originalName || 'image')));
  return base.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 42) || 'boond-media';
}

export function isVercelBlobUrl(url) {
  try {
    const u = new URL(String(url || ''));
    return u.hostname.endsWith('.blob.vercel-storage.com') || u.hostname === 'blob.vercel-storage.com';
  } catch {
    return false;
  }
}

export function isLocalUploadUrl(url) {
  const s = String(url || '');
  return s.startsWith('/uploads/') && !s.includes('..') && !s.includes('\\');
}

export function isManagedMediaUrl(url) {
  return isVercelBlobUrl(url) || isLocalUploadUrl(url);
}

export function getStorageStatus() {
  if (config.blobReadWriteToken) {
    return {
      provider: 'vercel_blob',
      configured: true,
      access: config.blobAccess,
      max_bytes: MAX_IMAGE_BYTES,
    };
  }
  if (config.isVercel) {
    return {
      provider: 'unconfigured_vercel_blob',
      configured: false,
      error: 'BLOB_READ_WRITE_TOKEN is required in production on Vercel for persistent media uploads.',
      max_bytes: MAX_IMAGE_BYTES,
    };
  }
  return {
    provider: 'local_disk_dev',
    configured: true,
    access: 'public',
    max_bytes: MAX_IMAGE_BYTES,
  };
}

function ensureLocalUploadsDir() {
  if (!fs.existsSync(config.uploadsDir)) {
    fs.mkdirSync(config.uploadsDir, { recursive: true });
  }
}

/**
 * Validates raw image buffer via magic bytes and size limit (never trusts MIME or extension alone).
 */
export function validateImageBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('No valid image file uploaded.');
    err.status = 400;
    throw err;
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    const err = new Error('Image must be 4 MB or smaller.');
    err.status = 413;
    throw err;
  }
  const detected = detectImageType(buffer);
  if (!detected) {
    const err = new Error('Unsupported file format. Please upload a real PNG, JPG, WEBP, or GIF image.');
    err.status = 400;
    throw err;
  }
  return detected;
}

async function putToVercelBlob({ pathname, buffer, mime }) {
  // Use official Vercel Blob REST API with server-only Bearer token
  const encodedPath = pathname.split('/').map(encodeURIComponent).join('/');
  const endpoint = `${config.blobApiBaseUrl}/${encodedPath}`;
  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${config.blobReadWriteToken}`,
      'x-api-version': config.blobApiVersion,
      'x-content-type': mime,
      'x-add-random-suffix': '0', // pathname already includes timestamp + crypto random suffix
      'x-access': config.blobAccess,
    },
    body: buffer,
  });

  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON error */ }

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || `Vercel Blob upload failed (HTTP ${res.status}).`;
    const err = new Error(msg);
    err.status = res.status >= 500 ? 502 : res.status;
    throw err;
  }

  const uploadedUrl = json?.url || json?.downloadUrl;
  if (!uploadedUrl) {
    const err = new Error('Vercel Blob response did not include a media URL.');
    err.status = 502;
    throw err;
  }
  return {
    url: uploadedUrl,
    pathname: json?.pathname || pathname,
    storage: 'vercel_blob',
  };
}

async function deleteFromVercelBlob(url) {
  const endpoint = `${config.blobApiBaseUrl}/delete`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.blobReadWriteToken}`,
      'x-api-version': config.blobApiVersion,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ urls: [url] }),
  });

  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
    const msg = json?.error?.message || json?.message || `Vercel Blob deletion failed (HTTP ${res.status}).`;
    const err = new Error(msg);
    err.status = res.status >= 500 ? 502 : res.status;
    throw err;
  }
  return true;
}

/**
 * Uploads a validated image buffer to Vercel Blob (when configured) or local dev uploads folder.
 */
export async function uploadImageAsset({ buffer, originalName = 'image', folder = 'products' }) {
  const detected = validateImageBuffer(buffer);
  const safeFolder = sanitizeFolder(folder);
  const safeBase = sanitizeBaseName(originalName);
  const uniqueName = `${safeBase}-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${detected.ext}`;
  const pathname = `boond/${safeFolder}/${uniqueName}`;

  if (config.blobReadWriteToken) {
    const result = await putToVercelBlob({ pathname, buffer, mime: detected.mime });
    return {
      url: result.url,
      pathname: result.pathname,
      filename: uniqueName,
      folder: safeFolder,
      mime: detected.mime,
      size_bytes: buffer.length,
      storage: 'vercel_blob',
      original_name: String(originalName || '').slice(0, 120),
    };
  }

  if (config.isVercel) {
    const err = new Error(
      'BLOB_READ_WRITE_TOKEN is not configured on this Vercel deployment. Add BLOB_READ_WRITE_TOKEN in Vercel Environment Variables to enable persistent image uploads.'
    );
    err.status = 503;
    throw err;
  }

  ensureLocalUploadsDir();
  const fullPath = path.join(config.uploadsDir, uniqueName);
  await fsp.writeFile(fullPath, buffer);
  return {
    url: `/uploads/${uniqueName}`,
    pathname: `/uploads/${uniqueName}`,
    filename: uniqueName,
    folder: safeFolder,
    mime: detected.mime,
    size_bytes: buffer.length,
    storage: 'local_disk_dev',
    original_name: String(originalName || '').slice(0, 120),
  };
}

/**
 * Deletes a previously uploaded managed image (never allows deleting static /assets/* or arbitrary external URLs).
 */
export async function deleteManagedImage(url) {
  const target = String(url || '').trim();
  if (!isManagedMediaUrl(target)) {
    return { deleted: false, reason: 'not_managed' };
  }

  if (isVercelBlobUrl(target)) {
    if (!config.blobReadWriteToken) {
      const err = new Error('BLOB_READ_WRITE_TOKEN is required to delete Vercel Blob assets.');
      err.status = 503;
      throw err;
    }
    await deleteFromVercelBlob(target);
    return { deleted: true, storage: 'vercel_blob' };
  }

  // Local dev upload deletion with strict traversal defense
  const file = path.basename(target.slice('/uploads/'.length));
  const resolved = path.resolve(config.uploadsDir, file);
  const baseDir = path.resolve(config.uploadsDir);
  if (!resolved.startsWith(baseDir + path.sep)) {
    const err = new Error('Invalid local media path.');
    err.status = 400;
    throw err;
  }
  try {
    await fsp.unlink(resolved);
    return { deleted: true, storage: 'local_disk_dev' };
  } catch (err) {
    if (err?.code === 'ENOENT') return { deleted: false, reason: 'already_missing' };
    throw err;
  }
}
