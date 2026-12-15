"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConfigManager = void 0;
exports.getConfigManager = getConfigManager;
exports.initializeConfigManager = initializeConfigManager;
const utils_1 = require("../../shared/utils");
const fs_1 = require("fs");
const path_1 = require("path");
class ConfigManager {
    db;
    config;
    listeners = new Set();
    constructor(db) {
        this.db = db || null;
        this.config = (0, utils_1.getDefaultConfig)();
        this.loadFromFile();
        if (this.db) {
            this.loadFromDatabase();
        }
    }
    // Loads config/default.json (the single plug-and-play config file) over
    // the built-in defaults. DB rows (see loadFromDatabase) still win last.
    loadFromFile() {
        try {
            const filePath = (0, path_1.join)(__dirname, '..', '..', 'config', 'default.json');
            if (!(0, fs_1.existsSync)(filePath))
                return;
            const parsed = JSON.parse((0, fs_1.readFileSync)(filePath, 'utf8'));
            if (parsed && typeof parsed === 'object') {
                this.config = (0, utils_1.mergeConfig)(this.config, parsed);
            }
        }
        catch (error) {
            console.error('[hmp-hogwarts-discipline] Failed to load config/default.json, using built-in defaults:', error);
        }
    }
    loadFromDatabase() {
        if (!this.db)
            return;
        const db = this.db.getConnection();
        const rows = db.prepare('SELECT key, value FROM config').all();
        for (const row of rows) {
            try {
                const value = JSON.parse(row.value);
                this.setNestedValue(this.config, row.key, value);
            }
            catch {
                this.setNestedValue(this.config, row.key, row.value);
            }
        }
    }
    setNestedValue(obj, path, value) {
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
    getNestedValue(obj, path) {
        const keys = path.split('.');
        let current = obj;
        for (const key of keys) {
            if (current === null || current === undefined)
                return undefined;
            current = current[key];
        }
        return current;
    }
    get(path) {
        return this.getNestedValue(this.config, path);
    }
    set(path, value, updatedBy = 'system') {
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
    getAll() {
        return (0, utils_1.deepClone)(this.config);
    }
    reload() {
        this.config = (0, utils_1.getDefaultConfig)();
        this.loadFromDatabase();
        this.notifyListeners();
    }
    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    notifyListeners() {
        const config = this.getAll();
        for (const listener of this.listeners) {
            try {
                listener(config);
            }
            catch (error) {
                console.error('[ConfigManager] Listener error:', error);
            }
        }
    }
    // Convenience methods for common config
    getCaseAutoAssign() {
        return this.get('case_auto_assign') === true;
    }
    setCaseAutoAssign(value, updatedBy) {
        this.set('case_auto_assign', value, updatedBy);
    }
    getCaseNotifyAssigned() {
        return this.get('case_notify_assigned') !== false;
    }
    setCaseNotifyAssigned(value, updatedBy) {
        this.set('case_notify_assigned', value, updatedBy);
    }
    getWitnessRequireVerification() {
        return this.get('witness_require_verification') !== false;
    }
    setWitnessRequireVerification(value, updatedBy) {
        this.set('witness_require_verification', value, updatedBy);
    }
    getAuditRetentionDays() {
        return parseInt(String(this.get('audit_retention_days') || '365'), 10);
    }
    setAuditRetentionDays(days, updatedBy) {
        this.set('audit_retention_days', Math.max(1, days), updatedBy);
    }
    getMaxCasesPerPage() {
        return parseInt(String(this.get('max_cases_per_page') || '25'), 10);
    }
    setMaxCasesPerPage(value, updatedBy) {
        this.set('max_cases_per_page', Math.max(1, Math.min(100, value)), updatedBy);
    }
    getCharacterNameFormat() {
        return this.get('character_name_format') || '{first} {last}';
    }
    setCharacterNameFormat(format, updatedBy) {
        this.set('character_name_format', format, updatedBy);
    }
}
exports.ConfigManager = ConfigManager;
let configInstance = null;
function getConfigManager(db) {
    if (!configInstance) {
        configInstance = new ConfigManager(db);
    }
    return configInstance;
}
function initializeConfigManager(db) {
    configInstance = new ConfigManager(db);
    return configInstance;
}
