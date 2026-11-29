import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import fs from 'node:fs';
import path from 'node:path';
import * as schema from './schema';

export type CrivoDb = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

export interface UserDb {
	db: CrivoDb;
	userId: number;
}

export interface DbConnection {
	sqlite: Database.Database;
	db: CrivoDb;
}

/**
 * Open a SQLite database with foreign keys and WAL mode enabled.
 */
export function createDb(dbPath: string): DbConnection {
	if (dbPath !== ':memory:') {
		fs.mkdirSync(path.dirname(dbPath), { recursive: true });
	}
	const sqlite = new Database(dbPath);
	sqlite.pragma('foreign_keys = ON');
	sqlite.pragma('journal_mode = WAL');
	const db = drizzle(sqlite, { schema });
	return { sqlite, db };
}

/**
 * Run Drizzle migrations from the project's drizzle/ directory.
 * Disables foreign keys outside Drizzle's transaction so SQLite table rebuilds succeed.
 */
export function runMigrations(db: CrivoDb, migrationsFolder = path.resolve('drizzle')): void {
	db.$client.pragma('foreign_keys = OFF');
	try {
		migrate(db, { migrationsFolder });
	} finally {
		db.$client.pragma('foreign_keys = ON');
	}
}

let cachedConnection: DbConnection | null = null;

/**
 * Lazy singleton database connection for the SvelteKit server.
 */
export function getDb(): CrivoDb {
	if (!cachedConnection) {
		const dbPath = process.env.CRIVO_DB_PATH ?? 'data/crivo.db';
		cachedConnection = createDb(dbPath);
		runMigrations(cachedConnection.db);
	}
	return cachedConnection.db;
}
