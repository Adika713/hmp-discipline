import { DatabaseManager, getDatabaseManager } from '../database';
import { Config } from '../../shared/types';
import { getDefaultConfig, mergeConfig, deepClone } from '../../shared/utils';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

export class ConfigManager {
  private db: DatabaseManager | null;
  private config: Config;
  private listeners: Set<(config: Config) => void> = new Set();

  constructor(db?: DatabaseManager | null) {
    this.db = db || null;
    this.config = getDefaultConfig();
    this.loadFromFile();
    if (this.db) {
      this.loadFromDatabase();
    }
  }

  // Loads config/default.json (the single plug-and-play config file) over
  // the built-in defaults. DB rows (see loadFromDatabase) still win last.
  private loadFromFile(): void {
    try {
      const filePath = join(__dirname, '..', '..', 'config', 'default.json');
      if (!existsSync(filePath)) return;
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        this.config = mergeConfig(this.config, parsed);
      }
    } catch (error) {
      console.error('[hmp-hogwarts-discipline] Failed to load config/default.json, using built-in defaults:', error);
    }
  }

  private loadFromDatabase(): void {
    if (!this.db) return;
    const db = this.db.getConnection();
    const rows = db.prepare('SELECT key, value FROM config').all() as { key: string; value: string }[];
    
    for (const row of rows) {
      try {
        const value = JSON.parse(row.value);
        this.setNestedValue(this.config, row.key, value);
      } catch {
        this.setNestedValue(this.config, row.key, row.value);
      }
    }
  }

  private setNestedValue(obj: any, path: string, value: any): void {
    const keys = path.split('.');
    let current = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!(keys[i] in current)) {
        current[keys[i]] = {};
      }
      current = current[keys[i]];
    }
    current[keys[keys.length - 1]] = value;
  }

  private getNestedValue(obj: any, path: string): any {
    const keys = path.split('.');
    let current = obj;
    for (const key of keys) {
      if (current === null || current === undefined) return undefined;
      current = current[key];
    }
    return current;
  }

  get<K extends keyof Config>(key: K): Config[K];
  get(path: string): any;
  get(path: string): any {
    return this.getNestedValue(this.config, path);
  }

  set<K extends keyof Config>(key: K, value: Config[K], updatedBy?: string): void;
  set(path: string, value: any, updatedBy?: string): void;
  set(path: string, value: any, updatedBy: string = 'system'): void {
    if (!this.db) {
      console.warn('[ConfigManager] Database not initialized, config change not persisted');
      return;
    }
    const db = this.db.getConnection();
    const oldValue = this.getNestedValue(this.config, path);
    
    if (JSON.stringify(oldValue) === JSON.stringify(value)) {
      return;
    }

    this.setNestedValue(this.config, path, value);
    
    db.prepare('INSERT OR REPLACE INTO config (key, value, description, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)')
      .run(path, JSON.stringify(value), '', Date.now(), updatedBy);

    this.notifyListeners();
  }

  getAll(): Config {
    return deepClone(this.config);
  }

  reload(): void {
    this.config = getDefaultConfig();
    this.loadFromDatabase();
    this.notifyListeners();
  }

  subscribe(listener: (config: Config) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(): void {
    const config = this.getAll();
    for (const listener of this.listeners) {
      try {
        listener(config);
      } catch (error) {
        console.error('[ConfigManager] Listener error:', error);
      }
    }
  }

  // Convenience methods for common config
  getCaseAutoAssign(): boolean {
    return this.get('case_auto_assign') === true;
  }

  setCaseAutoAssign(value: boolean, updatedBy?: string): void {
    this.set('case_auto_assign', value, updatedBy);
  }

  getCaseNotifyAssigned(): boolean {
    return this.get('case_notify_assigned') !== false;
  }

  setCaseNotifyAssigned(value: boolean, updatedBy?: string): void {
    this.set('case_notify_assigned', value, updatedBy);
  }

  getWitnessRequireVerification(): boolean {
    return this.get('witness_require_verification') !== false;
  }

  setWitnessRequireVerification(value: boolean, updatedBy?: string): void {
    this.set('witness_require_verification', value, updatedBy);
  }

  getAuditRetentionDays(): number {
    return parseInt(String(this.get('audit_retention_days') || '365'), 10);
  }

  setAuditRetentionDays(days: number, updatedBy?: string): void {
    this.set('audit_retention_days', Math.max(1, days), updatedBy);
  }

  getMaxCasesPerPage(): number {
    return parseInt(String(this.get('max_cases_per_page') || '25'), 10);
  }

  setMaxCasesPerPage(value: number, updatedBy?: string): void {
    this.set('max_cases_per_page', Math.max(1, Math.min(100, value)), updatedBy);
  }

  getCharacterNameFormat(): string {
    return this.get('character_name_format') || '{first} {last}';
  }

  setCharacterNameFormat(format: string, updatedBy?: string): void {
    this.set('character_name_format', format, updatedBy);
  }
}

let configInstance: ConfigManager | null = null;

export function getConfigManager(db?: DatabaseManager | null): ConfigManager {
  if (!configInstance) {
    configInstance = new ConfigManager(db);
  }
  return configInstance;
}

export function initializeConfigManager(db?: DatabaseManager | null): ConfigManager {
  configInstance = new ConfigManager(db);
  return configInstance;
}
