import { initDatabase } from './db/client.mjs';
import { createRepositories, seedDocumentDatabase } from './repositories/index.mjs';

const adapter = await initDatabase();
const repos = await createRepositories(adapter);
await seedDocumentDatabase(repos, { forceLogAdmin: false });
console.log(`BOOND document database (${adapter.kind}) initialized and seeded successfully.`);
await adapter.close();
