import { join, dirname } from 'path';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'fs';
import { DatabaseConfig } from '../../shared/types';
import { getDefaultConfig } from '../../shared/utils';

let SQL: any = null;

/** The already-loaded sql.js module (set during discipline DB init), or null before init. */
export function getLoadedSqlJs(): any {
  return SQL;
}

/** Ensure sql.js is loaded (used by the read-only generic character provider). */
export async function ensureSqlJsLoaded(): Promise<any> {
  await loadSqlJs();
  return SQL;
}

async function loadSqlJs(): Promise<void> {
  if (!SQL) {
    try {
      const initSqlJs = await import('sql.js');
      SQL = await initSqlJs.default();
    } catch (primaryError) {
      // Plug-and-play fallback: vendored sql.js shipped inside the resource
      // (vendor/sql.js/), used when node_modules is absent (fresh clone).
      try {
        const vendorDir = join(__dirname, '..', '..', 'vendor', 'sql.js');
        const vendored = require(join(vendorDir, 'sql-wasm.js'));
        const factory = vendored && vendored.default ? vendored.default : vendored;
        SQL = await factory({
          locateFile: (file: string) => join(vendorDir, file)
        });
        console.log('[hmp-hogwarts-discipline] Loaded vendored sql.js (vendor/sql.js)');
      } catch (error) {
        console.error('[hmp-hogwarts-discipline] Failed to load sql.js:', primaryError, error);
        throw new Error('sql.js failed to load');
      }
    }
  }
}

class SqlJsStatement {
  private stmt: any;
  private db: any;
  private boundParams: any[] = [];

  constructor(stmt: any, db: any) {
    this.stmt = stmt;
    this.db = db;
  }

  bind(...params: any[]): this {
    this.boundParams = this.normalizeParams(params);
    return this;
  }

  private normalizeParams(params: any[]): any[] {
    return params.map((p) => (p === undefined ? null : p));
  }

  run(...params: any[]): { changes: number; lastInsertRowid: number } {
    if (params.length > 0) {
      this.stmt.bind(this.normalizeParams(params));
    } else if (this.boundParams.length > 0) {
      this.stmt.bind(this.boundParams);
    }
    this.stmt.step();
    const changes = this.db.getChanges();
    this.stmt.free();
    return { changes, lastInsertRowid: 0 };
  }

  get(...params: any[]): any {
    if (params.length > 0) {
      this.stmt.bind(this.normalizeParams(params));
    } else if (this.boundParams.length > 0) {
      this.stmt.bind(this.boundParams);
    }
    if (this.stmt.step()) {
      const row = this.stmt.getAsObject();
      this.stmt.free();
      return row;
    }
    this.stmt.free();
    return undefined;
  }

  all(...params: any[]): any[] {
    if (params.length > 0) {
      this.stmt.bind(this.normalizeParams(params));
    } else if (this.boundParams.length > 0) {
      this.stmt.bind(this.boundParams);
    }
    const results: any[] = [];
    while (this.stmt.step()) {
      results.push(this.stmt.getAsObject());
    }
    this.stmt.free();
    return results;
  }

  iterate(): IterableIterator<any> {
    const self = this;
    return {
      next(): IteratorResult<any> {
        if (self.stmt.step()) {
          return { value: self.stmt.getAsObject(), done: false };
        }
        self.stmt.free();
        return { value: undefined, done: true };
      },
      [Symbol.iterator](): IterableIterator<any> {
        return this;
      }
    };
  }
}

class SqlJsDatabase {
  private db: any;

  constructor(db: any) {
    this.db = db;
  }

  prepare(sql: string): SqlJsStatement {
    return new SqlJsStatement(this.db.prepare(sql), this);
  }

  exec(sql: string): any[] {
    return this.db.exec(sql);
  }

  close(): void {
    this.db.close();
  }

  export(): Uint8Array {
    return this.db.export();
  }

  getChanges(): number {
    return this.db.getRowsModified ? this.db.getRowsModified() : 0;
  }
}

export class DatabaseManager {
  private db: SqlJsDatabase | null = null;
  private config: DatabaseConfig;
  private migrationsPath: string;
  private isInitialized: boolean = false;
  private dbFilePath: string;

  constructor(config?: Partial<DatabaseConfig>, migrationsPath?: string) {
    const defaultConfig = getDefaultConfig();
    this.config = { ...defaultConfig.database, ...config };
    this.migrationsPath = migrationsPath || join(process.cwd(), 'migrations');
    this.dbFilePath = this.config.filename;
  }

  async initialize(): Promise<void> {
    if (this.isInitialized && this.db) {
      return;
    }

    await loadSqlJs();

    const dbDir = dirname(this.dbFilePath);
    if (!existsSync(dbDir)) {
      mkdirSync(dbDir, { recursive: true });
    }

    let fileBuffer: Uint8Array | undefined;
    if (existsSync(this.dbFilePath)) {
      const fileData = readFileSync(this.dbFilePath);
      fileBuffer = new Uint8Array(fileData);
    }

    const rawDb = new SQL.Database(fileBuffer);
    this.db = new SqlJsDatabase(rawDb);

    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec('PRAGMA busy_timeout = 5000');

    await this.runMigrations();
    this.isInitialized = true;
  }

  getConnection(): SqlJsDatabase {
    if (!this.db) {
      throw new Error('Database not initialized. Call initialize() first.');
    }
    return this.db;
  }

  close(): void {
    if (this.db) {
      const data = this.db.export();
      writeFileSync(this.dbFilePath, Buffer.from(data));
      this.db.close();
      this.db = null;
      this.isInitialized = false;
    }
  }

  private async runMigrations(): Promise<void> {
    if (!this.db) return;

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ${this.config.migrationsTable} (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      )
    `);

    const appliedMigrations = this.db.prepare(`SELECT id FROM ${this.config.migrationsTable}`).all() as { id: string }[];
    const appliedIds = new Set(appliedMigrations.map(m => m.id));

    const migrationFiles = this.getMigrationFiles();
    
    for (const migration of migrationFiles) {
      if (!appliedIds.has(migration.id)) {
        this.applyMigration(migration);
      }
    }
  }

  private getMigrationFiles(): Array<{ id: string; name: string; sql: string }> {
    if (!existsSync(this.migrationsPath)) {
      return [];
    }

    const fs = require('fs');
    const files = fs.readdirSync(this.migrationsPath)
      .filter((f: string) => f.endsWith('.sql'))
      .sort();

    return files.map((file: string) => {
      const id = file.replace('.sql', '');
      const sql = fs.readFileSync(join(this.migrationsPath, file), 'utf-8');
      return { id, name: file, sql };
    });
  }

  private applyMigration(migration: { id: string; name: string; sql: string }): void {
    if (!this.db) return;

    try {
      this.db.exec('BEGIN TRANSACTION');
      
      // Execute the entire migration SQL at once - sql.js supports multiple statements
      this.db.exec(migration.sql);
      
      this.db.prepare(`INSERT INTO ${this.config.migrationsTable} (id, name, applied_at) VALUES (?, ?, ?)`)
        .run(migration.id, migration.name, Date.now());
      this.db.exec('COMMIT');
      console.log(`[${this.config.migrationsTable}] Applied migration: ${migration.name}`);
    } catch (error) {
      this.db.exec('ROLLBACK');
      console.error(`[${this.config.migrationsTable}] Failed to apply migration ${migration.name}:`, error);
      throw error;
    }
  }

  transaction<T>(fn: (db: SqlJsDatabase) => T): T {
    if (!this.db) throw new Error('Database not initialized');
    this.db.exec('BEGIN TRANSACTION');
    try {
      const result = fn(this.db);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  backup(destinationPath: string): void {
    if (!this.db) throw new Error('Database not initialized');
    const data = this.db.export();
    writeFileSync(destinationPath, Buffer.from(data));
  }

  vacuum(): void {
    if (!this.db) throw new Error('Database not initialized');
    this.db.exec('VACUUM');
  }

  analyze(): void {
    if (!this.db) throw new Error('Database not initialized');
    this.db.exec('ANALYZE');
  }

  getStats(): { pageCount: number; pageSize: number; freelistCount: number } {
    if (!this.db) throw new Error('Database not initialized');
    const pageCount = this.db.prepare('PRAGMA page_count').get() as { page_count: number };
    const pageSize = this.db.prepare('PRAGMA page_size').get() as { page_size: number };
    const freelistCount = this.db.prepare('PRAGMA freelist_count').get() as { freelist_count: number };
    return {
      pageCount: pageCount?.page_count || 0,
      pageSize: pageSize?.page_size || 0,
      freelistCount: freelistCount?.freelist_count || 0
    };
  }
}

let instance: DatabaseManager | null = null;

export function getDatabaseManager(config?: Partial<DatabaseConfig>, migrationsPath?: string): DatabaseManager {
  if (!instance) {
    instance = new DatabaseManager(config, migrationsPath);
  }
  return instance;
}

export async function initializeDatabase(config?: Partial<DatabaseConfig>, migrationsPath?: string): Promise<DatabaseManager> {
  const manager = getDatabaseManager(config, migrationsPath);
  await manager.initialize();
  return manager;
}

export async function closeDatabase(): Promise<void> {
  if (instance) {
    instance.close();
    instance = null;
  }
}