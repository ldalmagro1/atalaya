import { openDatabase, type Db } from '@atalaya/core';
import { migrate } from './db.js';

/** Base en memoria con las migraciones reales, para los tests. */
export function testDb(): Db {
  const db = openDatabase({ path: ':memory:' });
  migrate(db);
  return db;
}
