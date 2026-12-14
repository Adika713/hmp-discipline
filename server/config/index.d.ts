import { DatabaseManager } from '../database';
import { Config } from '../../shared/types';
export declare class ConfigManager {
    private db;
    private config;
    private listeners;
    constructor(db?: DatabaseManager | null);
    private loadFromDatabase;
    private setNestedValue;
    private getNestedValue;
    get<K extends keyof Config>(key: K): Config[K];
    get(path: string): any;
    set<K extends keyof Config>(key: K, value: Config[K], updatedBy?: string): void;
    set(path: string, value: any, updatedBy?: string): void;
    getAll(): Config;
    reload(): void;
    subscribe(listener: (config: Config) => void): () => void;
    private notifyListeners;
    getCaseAutoAssign(): boolean;
    setCaseAutoAssign(value: boolean, updatedBy?: string): void;
    getCaseNotifyAssigned(): boolean;
    setCaseNotifyAssigned(value: boolean, updatedBy?: string): void;
    getWitnessRequireVerification(): boolean;
    setWitnessRequireVerification(value: boolean, updatedBy?: string): void;
    getAuditRetentionDays(): number;
    setAuditRetentionDays(days: number, updatedBy?: string): void;
    getMaxCasesPerPage(): number;
    setMaxCasesPerPage(value: number, updatedBy?: string): void;
    getCharacterNameFormat(): string;
    setCharacterNameFormat(format: string, updatedBy?: string): void;
}
export declare function getConfigManager(db?: DatabaseManager | null): ConfigManager;
export declare function initializeConfigManager(db?: DatabaseManager | null): ConfigManager;
//# sourceMappingURL=index.d.ts.map