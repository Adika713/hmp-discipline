import { DatabaseConfig } from '../../shared/types';
declare class SqlJsStatement {
    private stmt;
    private db;
    private boundParams;
    constructor(stmt: any, db: any);
    bind(...params: any[]): this;
    run(...params: any[]): {
        changes: number;
        lastInsertRowid: number;
    };
    get(...params: any[]): any;
    all(...params: any[]): any[];
    iterate(): IterableIterator<any>;
}
declare class SqlJsDatabase {
    private db;
    constructor(db: any);
    prepare(sql: string): SqlJsStatement;
    exec(sql: string): any[];
    close(): void;
    export(): Uint8Array;
    getChanges(): number;
}
export declare class DatabaseManager {
    private db;
    private config;
    private migrationsPath;
    private isInitialized;
    private dbFilePath;
    constructor(config?: Partial<DatabaseConfig>, migrationsPath?: string);
    initialize(): Promise<void>;
    getConnection(): SqlJsDatabase;
    close(): void;
    private runMigrations;
    private getMigrationFiles;
    private applyMigration;
    transaction<T>(fn: (db: SqlJsDatabase) => T): T;
    backup(destinationPath: string): void;
    vacuum(): void;
    analyze(): void;
    getStats(): {
        pageCount: number;
        pageSize: number;
        freelistCount: number;
    };
}
export declare function getDatabaseManager(config?: Partial<DatabaseConfig>, migrationsPath?: string): DatabaseManager;
export declare function initializeDatabase(config?: Partial<DatabaseConfig>, migrationsPath?: string): Promise<DatabaseManager>;
export declare function closeDatabase(): Promise<void>;
export {};
//# sourceMappingURL=index.d.ts.map