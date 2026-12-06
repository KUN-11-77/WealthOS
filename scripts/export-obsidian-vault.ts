import { openDb } from '../core/src/infrastructure/db.ts';
import { exportBusinessVault } from '../core/src/services/obsidian.ts';

const target = process.argv.find((a) => a.startsWith('--target='))?.split('=')[1];
const db = openDb();
const result = exportBusinessVault(db, target, { force: process.argv.includes('--force') });
console.log(JSON.stringify(result, null, 2));
