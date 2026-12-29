import { config } from '../config.mjs';
import { LocalDocumentAdapter } from './local-doc-adapter.mjs';
import { MongoDocumentAdapter } from './mongo-adapter.mjs';

let adapterInstance = null;
let initPromise = null;

export function createAdapter() {
  if (config.mongodbUri) {
    return new MongoDocumentAdapter({
      uri: config.mongodbUri,
      dbName: config.mongodbDbName,
    });
  }
  return new LocalDocumentAdapter({ dir: config.docDbDir });
}

export function getDbAdapter() {
  if (!adapterInstance) {
    adapterInstance = createAdapter();
  }
  return adapterInstance;
}

export async function initDatabase() {
  if (!initPromise) {
    initPromise = (async () => {
      const adapter = getDbAdapter();
      await adapter.connect();
      await adapter.ensureIndexes();
      if (config.isVercel && !adapter.isPersistentProduction) {
        console.warn(
          '[BOOND] WARNING: Running on Vercel without MONGODB_URI. Falling back to ephemeral /tmp document store — data will NOT persist across serverless invocations. Set MONGODB_URI (MongoDB Atlas) for production.'
        );
      }
      return adapter;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export function getPersistenceMeta() {
  const adapter = getDbAdapter();
  return {
    engine: adapter.kind,
    persistent_production: adapter.isPersistentProduction,
    doc_store_ready: true,
    media_storage: config.blobReadWriteToken ? 'vercel_blob' : (config.isVercel ? 'unconfigured_vercel_blob' : 'local_disk_dev'),
  };
}
