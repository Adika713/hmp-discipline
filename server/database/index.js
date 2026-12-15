"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DatabaseManager = exports.DEFAULT_DB_RELATIVE_PATH = void 0;
exports.getLoadedSqlJs = getLoadedSqlJs;
exports.ensureSqlJsLoaded = ensureSqlJsLoaded;
exports.resolveDatabasePath = resolveDatabasePath;
exports.getDatabaseManager = getDatabaseManager;
exports.initializeDatabase = initializeDatabase;
exports.closeDatabase = closeDatabase;
const path_1 = require("path");
const fs_1 = require("fs");
const utils_1 = require("../../shared/utils");
let SQL = null;
/** The already-loaded sql.js module (set during discipline DB init), or null before init. */
function getLoadedSqlJs() {
    return SQL;
}
/** Ensure sql.js is loaded (used by the read-only generic character provider). */
async function ensureSqlJsLoaded() {
    await loadSqlJs();
    return SQL;
}
async function loadSqlJs() {
    if (!SQL) {
        try {
            const initSqlJs = await import('sql.js');
            SQL = await initSqlJs.default();
        }
        catch (primaryError) {
            // Plug-and-play fallback: vendored sql.js shipped inside the resource
            // (vendor/sql.js/), used when node_modules is absent (fresh clone).
            try {
                const vendorDir = (0, path_1.join)(__dirname, '..', '..', 'vendor', 'sql.js');
                const vendored = require((0, path_1.join)(vendorDir, 'sql-wasm.js'));
                const factory = vendored && vendored.default ? vendored.default : vendored;
                SQL = await factory({
                    locateFile: (file) => (0, path_1.join)(vendorDir, file)
                });
                console.log('[hmp-hogwarts-discipline] Loaded vendored sql.js (vendor/sql.js)');
            }
            catch (error) {
                console.error('[hmp-hogwarts-discipline] Failed to load sql.js:', primaryError, error);
                throw new Error('sql.js failed to load');
            }
        }
    }
}
class SqlJsStatement {
    stmt;
    db;
    boundParams = [];
    constructor(stmt, db) {
        this.stmt = stmt;
        this.db = db;
    }
    bind(...params) {
        this.boundParams = this.normalizeParams(params);
        return this;
    }
    normalizeParams(params) {
        return params.map((p) => (p === undefined ? null : p));
    }
    run(...params) {
        if (params.length > 0) {
            this.stmt.bind(this.normalizeParams(params));
        }
        else if (this.boundParams.length > 0) {
            this.stmt.bind(this.boundParams);
        }
        this.stmt.step();
        const changes = this.db.getChanges();
        this.stmt.free();
        return { changes, lastInsertRowid: 0 };
    }
    get(...params) {
        if (params.length > 0) {
            this.stmt.bind(this.normalizeParams(params));
        }
        else if (this.boundParams.length > 0) {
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
    all(...params) {
        if (params.length > 0) {
            this.stmt.bind(this.normalizeParams(params));
        }
        else if (this.boundParams.length > 0) {
            this.stmt.bind(this.boundParams);
        }
        const results = [];
        while (this.stmt.step()) {
            results.push(this.stmt.getAsObject());
        }
        this.stmt.free();
        return results;
    }
    iterate() {
        const self = this;
        return {
            next() {
                if (self.stmt.step()) {
                    return { value: self.stmt.getAsObject(), done: false };
                }
                self.stmt.free();
                return { value: undefined, done: true };
            },
            [Symbol.iterator]() {
                return this;
            }
        };
    }
}
class SqlJsDatabase {
    db;
    constructor(db) {
        this.db = db;
    }
    prepare(sql) {
        return new SqlJsStatement(this.db.prepare(sql), this);
    }
    exec(sql) {
        return this.db.exec(sql);
    }
    close() {
        this.db.close();
    }
    export() {
        return this.db.export();
    }
    getChanges() {
        return this.db.getRowsModified ? this.db.getRowsModified() : 0;
    }
}
/** Default DB location relative to the resource root (zero-config installs). */
exports.DEFAULT_DB_RELATIVE_PATH = 'data/hmp-hogwarts-discipline.db';
function existingFileMtime(file) {
    try {
        const st = (0, fs_1.statSync)(file);
        return st.isFile() && st.size > 0 ? st.mtimeMs : null;
    }
    catch (_) {
        return null;
    }
}
/**
 * Database location resolution, in order:
 * 1. Explicit config value wins. Absolute paths are used as-is. Relative
 *    paths resolve against the resource root; for backward compatibility a
 *    relative path that only exists relative to the server working
 *    directory (legacy installs with a bare filename in the server root)
 *    is honored when the resource-relative file does not exist.
 * 2. With no explicit value, an existing discipline DB in common locations
 *    (resource root, ./data/, ./db/, legacy server-root filename, cwd) is
 *    discovered — the newest valid file wins.
 * 3. Otherwise the portable default inside the resource:
 *    <resource>/data/hmp-hogwarts-discipline.db (directory auto-created).
 */
function resolveDatabasePath(configured, resourceRoot) {
    const value = typeof configured === 'string' ? configured.trim() : '';
    if (value) {
        if ((0, path_1.isAbsolute)(value)) {
            return { path: value, source: 'explicit-config' };
        }
        const resourceRelative = (0, path_1.resolve)(resourceRoot, value);
        if (existingFileMtime(resourceRelative) !== null) {
            return { path: resourceRelative, source: 'explicit-config' };
        }
        const cwdRelative = (0, path_1.resolve)(process.cwd(), value);
        if (cwdRelative !== resourceRelative && existingFileMtime(cwdRelative) !== null) {
            return { path: cwdRelative, source: 'explicit-config' };
        }
        return { path: resourceRelative, source: 'explicit-config' };
    }
    const candidates = [
        (0, path_1.join)(resourceRoot, 'hmp-hogwarts-discipline.db'),
        (0, path_1.join)(resourceRoot, 'data', 'hmp-hogwarts-discipline.db'),
        (0, path_1.join)(resourceRoot, 'db', 'hmp-hogwarts-discipline.db'),
        (0, path_1.join)(resourceRoot, '..', 'hmp-hogwarts-discipline.db'),
        (0, path_1.join)(resourceRoot, '..', '..', 'hmp-hogwarts-discipline.db'),
        (0, path_1.join)(process.cwd(), 'hmp-hogwarts-discipline.db')
    ];
    const seen = new Set();
    let best = null;
    for (const candidate of candidates) {
        const resolved = (0, path_1.resolve)(candidate);
        if (seen.has(resolved))
            continue;
        seen.add(resolved);
        const mtime = existingFileMtime(resolved);
        if (mtime !== null && (!best || mtime > best.mtime)) {
            best = { path: resolved, mtime };
        }
    }
    if (best) {
        return { path: best.path, source: 'discovered-existing' };
    }
    return { path: (0, path_1.join)(resourceRoot, 'data', 'hmp-hogwarts-discipline.db'), source: 'default' };
}
class DatabaseManager {
    db = null;
    config;
    migrationsPath;
    isInitialized = false;
    dbFilePath;
    dbPathSource = 'default';
    constructor(config, migrationsPath) {
        const defaultConfig = (0, utils_1.getDefaultConfig)();
        this.config = { ...defaultConfig.database, ...config };
        this.migrationsPath = migrationsPath || (0, path_1.join)(process.cwd(), 'migrations');
        const resourceRoot = (0, path_1.join)(__dirname, '..', '..');
        const resolved = resolveDatabasePath(this.config.filename, resourceRoot);
        this.dbFilePath = resolved.path;
        this.dbPathSource = resolved.source;
    }
    /** Resolved DB file path (explicit config > discovered existing > default). */
    getDbFilePath() {
        return this.dbFilePath;
    }
    getDbPathSource() {
        return this.dbPathSource;
    }
    async initialize() {
        if (this.isInitialized && this.db) {
            return;
        }
        await loadSqlJs();
        console.log(`[hmp-hogwarts-discipline] Database file: ${this.dbFilePath} (source: ${this.dbPathSource})`);
        const dbDir = (0, path_1.dirname)(this.dbFilePath);
        if (!(0, fs_1.existsSync)(dbDir)) {
            (0, fs_1.mkdirSync)(dbDir, { recursive: true });
        }
        let fileBuffer;
        if ((0, fs_1.existsSync)(this.dbFilePath)) {
            const fileData = (0, fs_1.readFileSync)(this.dbFilePath);
            fileBuffer = new Uint8Array(fileData);
        }
        const rawDb = new SQL.Database(fileBuffer);
        this.db = new SqlJsDatabase(rawDb);
        this.db.exec('PRAGMA foreign_keys = ON');
        this.db.exec('PRAGMA busy_timeout = 5000');
        await this.runMigrations();
        this.isInitialized = true;
    }
    getConnection() {
        if (!this.db) {
            throw new Error('Database not initialized. Call initialize() first.');
        }
        return this.db;
    }
    close() {
        if (this.db) {
            const data = this.db.export();
            (0, fs_1.writeFileSync)(this.dbFilePath, Buffer.from(data));
            this.db.close();
            this.db = null;
            this.isInitialized = false;
        }
    }
    async runMigrations() {
        if (!this.db)
            return;
        this.db.exec(`
      CREATE TABLE IF NOT EXISTS ${this.config.migrationsTable} (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      )
    `);
        const appliedMigrations = this.db.prepare(`SELECT id FROM ${this.config.migrationsTable}`).all();
        const appliedIds = new Set(appliedMigrations.map(m => m.id));
        const migrationFiles = this.getMigrationFiles();
        for (const migration of migrationFiles) {
            if (!appliedIds.has(migration.id)) {
                this.applyMigration(migration);
            }
        }
    }
    getMigrationFiles() {
        if (!(0, fs_1.existsSync)(this.migrationsPath)) {
            return [];
        }
        const fs = require('fs');
        const files = fs.readdirSync(this.migrationsPath)
            .filter((f) => f.endsWith('.sql'))
            .sort();
        return files.map((file) => {
            const id = file.replace('.sql', '');
            const sql = fs.readFileSync((0, path_1.join)(this.migrationsPath, file), 'utf-8');
            return { id, name: file, sql };
        });
    }
    applyMigration(migration) {
        if (!this.db)
            return;
        try {
            this.db.exec('BEGIN TRANSACTION');
            // Execute the entire migration SQL at once - sql.js supports multiple statements
            this.db.exec(migration.sql);
            this.db.prepare(`INSERT INTO ${this.config.migrationsTable} (id, name, applied_at) VALUES (?, ?, ?)`)
                .run(migration.id, migration.name, Date.now());
            this.db.exec('COMMIT');
            console.log(`[${this.config.migrationsTable}] Applied migration: ${migration.name}`);
        }
        catch (error) {
            this.db.exec('ROLLBACK');
            console.error(`[${this.config.migrationsTable}] Failed to apply migration ${migration.name}:`, error);
            throw error;
        }
    }
    transaction(fn) {
        if (!this.db)
            throw new Error('Database not initialized');
        this.db.exec('BEGIN TRANSACTION');
        try {
            const result = fn(this.db);
            this.db.exec('COMMIT');
            return result;
        }
        catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
    }
    backup(destinationPath) {
        if (!this.db)
            throw new Error('Database not initialized');
        const data = this.db.export();
        (0, fs_1.writeFileSync)(destinationPath, Buffer.from(data));
    }
    vacuum() {
        if (!this.db)
            throw new Error('Database not initialized');
        this.db.exec('VACUUM');
    }
    analyze() {
        if (!this.db)
            throw new Error('Database not initialized');
        this.db.exec('ANALYZE');
    }
    getStats() {
        if (!this.db)
            throw new Error('Database not initialized');
        const pageCount = this.db.prepare('PRAGMA page_count').get();
        const pageSize = this.db.prepare('PRAGMA page_size').get();
        const freelistCount = this.db.prepare('PRAGMA freelist_count').get();
        return {
            pageCount: pageCount?.page_count || 0,
            pageSize: pageSize?.page_size || 0,
            freelistCount: freelistCount?.freelist_count || 0
        };
    }
}
exports.DatabaseManager = DatabaseManager;
let instance = null;
function getDatabaseManager(config, migrationsPath) {
    if (!instance) {
        instance = new DatabaseManager(config, migrationsPath);
    }
    return instance;
}
async function initializeDatabase(config, migrationsPath) {
    const manager = getDatabaseManager(config, migrationsPath);
    await manager.initialize();
    return manager;
}
async function closeDatabase() {
    if (instance) {
        instance.close();
        instance = null;
    }
}
