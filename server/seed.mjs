import { seedDatabase } from './db.mjs';

seedDatabase({ forceLogAdmin: false });
console.log('BOOND database schema initialized and seeded successfully.');
