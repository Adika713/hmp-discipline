"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JsonCharacterProvider = void 0;
exports.sanitizeExternalId = sanitizeExternalId;
exports.resolveCharacterProvider = resolveCharacterProvider;
exports.currentConfig = currentConfig;
exports.getActiveCharacterProvider = getActiveCharacterProvider;
const fs_1 = require("fs");
const path_1 = require("path");
const config_1 = require("../config");
/** Same sanitization academy-characters uses for its per-account files. */
function sanitizeExternalId(value) {
    return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}
function resourceRoot() {
    // This file compiles to server/services/characterProvider.js.
    return (0, path_1.join)(__dirname, '..', '..');
}
const SKIP_FILES = new Set([
    'intros.json',
    'clothing.json',
    'character-titles.json',
    'permissions.json',
    'roles.json',
    'meta.json',
    'years.json',
    'occupations.json'
]);
class JsonCharacterProvider {
    name;
    resourceName;
    dataDirOverride;
    yearsFile;
    constructor(name, resourceName, dataDirOverride, yearsFile) {
        this.name = name;
        this.resourceName = resourceName;
        this.dataDirOverride = dataDirOverride;
        this.yearsFile = yearsFile;
    }
    dataDir() {
        if (this.dataDirOverride) {
            return (0, path_1.isAbsolute)(this.dataDirOverride) ? this.dataDirOverride : (0, path_1.join)(resourceRoot(), this.dataDirOverride);
        }
        return (0, path_1.join)(resourceRoot(), '..', this.resourceName, 'server', 'data');
    }
    available() {
        try {
            return (0, fs_1.existsSync)(this.dataDir());
        }
        catch (_) {
            return false;
        }
    }
    readByExternalId(externalId) {
        const id = sanitizeExternalId(externalId);
        if (!id)
            return null;
        try {
            const raw = JSON.parse((0, fs_1.readFileSync)((0, path_1.join)(this.dataDir(), id + '.json'), 'utf8'));
            return this.toExternal(id, raw);
        }
        catch (_) {
            return null;
        }
    }
    readForNickname(nickname) {
        return this.readByExternalId(nickname);
    }
    listAll(limit = 500) {
        const dir = this.dataDir();
        let files = [];
        try {
            files = (0, fs_1.readdirSync)(dir);
        }
        catch (_) {
            return [];
        }
        const out = [];
        for (const file of files) {
            if (!file.endsWith('.json') || SKIP_FILES.has(file))
                continue;
            const id = sanitizeExternalId(file.slice(0, -'.json'.length));
            if (!id)
                continue;
            try {
                const raw = JSON.parse((0, fs_1.readFileSync)((0, path_1.join)(dir, file), 'utf8'));
                const ext = this.toExternal(id, raw);
                if (ext)
                    out.push(ext);
                if (out.length >= limit)
                    break;
            }
            catch (_) { }
        }
        return out;
    }
    toExternal(id, raw) {
        if (!raw || typeof raw !== 'object')
            return null;
        const firstName = String(raw.firstName ?? raw.first ?? '').trim();
        const lastName = String(raw.lastName ?? raw.last ?? '').trim();
        if (!firstName || !lastName)
            return null;
        let house = null;
        if (raw.sorting && raw.sorting.ceremonyCompleted && typeof raw.sorting.house === 'string' && raw.sorting.house.trim()) {
            house = raw.sorting.house.trim();
        }
        else if (typeof raw.house === 'string' && raw.house.trim()) {
            house = raw.house.trim();
        }
        let year = null;
        const rawYear = Number(raw.year);
        if (Number.isInteger(rawYear) && rawYear > 0) {
            year = rawYear;
        }
        else if (this.yearsFile) {
            try {
                const years = JSON.parse((0, fs_1.readFileSync)(this.yearsFile, 'utf8'));
                const yearValue = Number(years?.[id]);
                if (Number.isInteger(yearValue) && yearValue > 0)
                    year = yearValue;
            }
            catch (_) { }
        }
        return { provider: this.name, externalId: id, firstName, lastName, house, year };
    }
}
exports.JsonCharacterProvider = JsonCharacterProvider;
function createProvider(name, config) {
    const override = typeof config?.characterProviderDataDir === 'string' && config.characterProviderDataDir.trim()
        ? config.characterProviderDataDir.trim()
        : undefined;
    if (name === 'academy_characters') {
        return new JsonCharacterProvider('academy_characters', 'academy-characters', override, (0, path_1.join)(resourceRoot(), '..', 'academy-menu', 'data', 'years.json'));
    }
    if (name === 'hmp_characters') {
        return new JsonCharacterProvider('hmp_characters', 'hmp_characters', override, undefined);
    }
    return null;
}
function resolveCharacterProvider(config) {
    const rawRequested = String(config?.characterProvider ?? 'auto').trim().toLowerCase();
    const requested = ['standalone', 'hmp_characters', 'academy_characters'].includes(rawRequested)
        ? rawRequested
        : 'auto';
    if (requested === 'standalone') {
        return { mode: 'standalone', requested, provider: null };
    }
    if (requested !== 'auto') {
        const provider = createProvider(requested, config);
        if (provider && provider.available()) {
            return { mode: 'external', requested, provider };
        }
        // Explicitly forced but not installed: stay external (no placeholder
        // characters) and surface the misconfiguration in the logs instead of
        // silently falling back to standalone rows.
        return { mode: 'external-unavailable', requested, provider };
    }
    for (const name of ['academy_characters', 'hmp_characters']) {
        const provider = createProvider(name, config);
        if (provider && provider.available()) {
            return { mode: 'external', requested, provider };
        }
    }
    return { mode: 'standalone', requested, provider: null };
}
function currentConfig() {
    try {
        return (0, config_1.getConfigManager)().getAll();
    }
    catch (_) {
        return null;
    }
}
function getActiveCharacterProvider(config) {
    const resolved = resolveCharacterProvider(config ?? currentConfig());
    return resolved.mode === 'external' ? resolved.provider : null;
}
