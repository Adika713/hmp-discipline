"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GenericCharacterProvider = exports.JsonCharacterProvider = exports.DEFAULT_IDENTIFIER_ORDER = void 0;
exports.sanitizeExternalId = sanitizeExternalId;
exports.collectPlayerIdentities = collectPlayerIdentities;
exports.orderedIdentities = orderedIdentities;
exports.resolveCharacterProvider = resolveCharacterProvider;
exports.getProviderChain = getProviderChain;
exports.currentConfig = currentConfig;
exports.getActiveCharacterProvider = getActiveCharacterProvider;
const fs_1 = require("fs");
const path_1 = require("path");
const config_1 = require("../config");
const database_1 = require("../database");
/** Same sanitization academy-characters uses for its per-account files. */
function sanitizeExternalId(value) {
    return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}
function resourceRoot() {
    // This file compiles to server/services/characterProvider.js.
    return (0, path_1.join)(__dirname, '..', '..');
}
/** Default order in which collected player identities are tried for matching. */
exports.DEFAULT_IDENTIFIER_ORDER = [
    'steamId', 'steam', 'steamHex', 'discordId', 'discord', 'license', 'identifier',
    'accountId', 'userId', 'serverId', 'id', 'nickname', 'name', 'displayName'
];
/**
 * Harvest every identity-ish field a player object might carry, defensively.
 * ArcaneMP player wrappers expose at least serverId/id/accountId/nickname;
 * other builds/scripts may add steam/discord/license/displayName or an
 * `identifiers` list (e.g. "steam:YOUR_STEAM_ID", "discord:YOUR_DISCORD_ID"). Only
 * non-empty string values are returned, keyed by normalized names.
 */
function collectPlayerIdentities(player) {
    const out = {};
    if (!player || typeof player !== 'object')
        return out;
    const put = (key, value) => {
        if (out[key])
            return;
        if (typeof value === 'string' && value.trim())
            out[key] = value.trim();
        else if (typeof value === 'number' && Number.isFinite(value))
            out[key] = String(value);
    };
    const keys = [
        ['serverId', ['serverId', 'serverID']],
        ['id', ['id']],
        ['accountId', ['accountId', 'accountID']],
        ['userId', ['userId', 'userID', 'uid']],
        ['steamId', ['steamId', 'steamID', 'steamid']],
        ['steam', ['steam']],
        ['steamHex', ['steamHex']],
        ['discordId', ['discordId', 'discordID', 'discordid']],
        ['discord', ['discord']],
        ['license', ['license']],
        ['identifier', ['identifier']],
        ['nickname', ['nickname', 'nick']],
        ['name', ['name']],
        ['displayName', ['displayName', 'display_name']]
    ];
    for (const [key, props] of keys) {
        for (const prop of props) {
            put(key, player[prop]);
            if (out[key])
                break;
        }
    }
    // FiveM-style identifiers list/map: "steam:...", "discord:...", "license:...".
    const rawIds = player.identifiers;
    const fromEntry = (entry) => {
        if (typeof entry !== 'string')
            return;
        const idx = entry.indexOf(':');
        if (idx <= 0)
            return;
        const kind = entry.slice(0, idx).trim().toLowerCase();
        const value = entry.slice(idx + 1).trim();
        if (!value)
            return;
        if (kind === 'steam') {
            put('steamId', value);
            put('steam', value);
        }
        else if (kind === 'discord') {
            put('discordId', value);
            put('discord', value);
        }
        else if (kind === 'license')
            put('license', value);
        else if (kind === 'ip')
            return;
        else
            put(kind, value);
    };
    if (Array.isArray(rawIds))
        rawIds.forEach(fromEntry);
    else if (rawIds && typeof rawIds === 'object') {
        for (const [k, v] of Object.entries(rawIds))
            fromEntry(`${k}:${String(v)}`);
    }
    return out;
}
/** Ordered [key, value] identity pairs according to the configured order (then any leftovers). */
function orderedIdentities(identities, order) {
    const wanted = (Array.isArray(order) && order.length ? order : exports.DEFAULT_IDENTIFIER_ORDER)
        .map(k => String(k).trim()).filter(Boolean);
    const pairs = [];
    const seen = new Set();
    for (const key of wanted) {
        const value = identities[key];
        if (value && !seen.has(key)) {
            pairs.push([key, value]);
            seen.add(key);
        }
    }
    for (const key of Object.keys(identities)) {
        if (!seen.has(key) && identities[key])
            pairs.push([key, identities[key]]);
    }
    return pairs;
}
function splitFullName(full) {
    const parts = full.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0)
        return { firstName: 'Unknown', lastName: 'Student' };
    if (parts.length === 1)
        return { firstName: parts[0], lastName: 'Student' };
    return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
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
    resolveForPlayer(identities) {
        for (const key of ['nickname', 'name', 'displayName']) {
            const value = identities[key];
            if (!value)
                continue;
            const ext = this.readForNickname(value);
            if (ext)
                return { ...ext, matchedBy: key };
        }
        return null;
    }
    resolveByExternalId(externalId) {
        return this.readByExternalId(externalId);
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
const SQL_IDENTIFIER = /^[A-Za-z0-9_]+$/;
function resolveConfiguredPath(p) {
    if (typeof p !== 'string' || !p.trim())
        return null;
    const trimmed = p.trim();
    return (0, path_1.isAbsolute)(trimmed) ? trimmed : (0, path_1.join)(resourceRoot(), trimmed);
}
/**
 * Generic read-only provider for custom character scripts. Sources:
 * sqlite (config dbPath/table/idColumns/name columns), json_file (single
 * JSON file: array, id-keyed map, or {characters:[...]}), json_dir (one
 * JSON object per file; matched by idField or filename stem).
 * `resource_export` is unsupported in this ArcaneMP build (no verified
 * cross-resource call pattern exists in shipped resources/types), so it
 * reports unavailable instead of inventing an API.
 */
class GenericCharacterProvider {
    config;
    identifierOrder;
    name = 'generic';
    unsupportedLogged = false;
    constructor(config, identifierOrder) {
        this.config = config;
        this.identifierOrder = identifierOrder;
    }
    sourceType() {
        return String(this.config?.sourceType ?? 'none').trim().toLowerCase();
    }
    available() {
        const type = this.sourceType();
        try {
            if (type === 'sqlite') {
                const dbPath = resolveConfiguredPath(this.config.dbPath);
                return !!dbPath && (0, fs_1.existsSync)(dbPath) && !!this.config.table && SQL_IDENTIFIER.test(this.config.table) &&
                    Array.isArray(this.config.idColumns) && this.config.idColumns.length > 0 &&
                    this.config.idColumns.every(c => SQL_IDENTIFIER.test(String(c)));
            }
            if (type === 'json_file') {
                const p = resolveConfiguredPath(this.config.path);
                return !!p && (0, fs_1.existsSync)(p);
            }
            if (type === 'json_dir') {
                const p = resolveConfiguredPath(this.config.path);
                return !!p && (0, fs_1.existsSync)(p) && (0, fs_1.statSync)(p).isDirectory();
            }
            if (type === 'resource_export') {
                if (!this.unsupportedLogged) {
                    this.unsupportedLogged = true;
                    console.warn('[hmp-hogwarts-discipline] characterProviderConfig sourceType "resource_export" is unsupported in this ArcaneMP build (no verified cross-resource export call pattern); use a sqlite/json_file/json_dir source instead');
                }
                return false;
            }
        }
        catch (_) {
            return false;
        }
        return false;
    }
    resolveForPlayer(identities) {
        const pairs = orderedIdentities(identities, this.identifierOrder);
        if (!pairs.length)
            return null;
        const type = this.sourceType();
        try {
            if (type === 'sqlite')
                return this.resolveSqlite(pairs);
            if (type === 'json_file' || type === 'json_dir')
                return this.resolveJson(pairs.map(([, v]) => v), pairs);
        }
        catch (_) {
            return null;
        }
        return null;
    }
    resolveByExternalId(externalId) {
        const id = String(externalId ?? '').trim();
        if (!id)
            return null;
        const type = this.sourceType();
        try {
            if (type === 'sqlite')
                return this.resolveSqlite([['externalId', id]]);
            if (type === 'json_file' || type === 'json_dir')
                return this.resolveJson([id], [['externalId', id]]);
        }
        catch (_) {
            return null;
        }
        return null;
    }
    listAll(limit = 500) {
        const type = this.sourceType();
        try {
            if (type === 'sqlite')
                return this.listSqlite(limit);
            if (type === 'json_file' || type === 'json_dir')
                return this.listJson(limit);
        }
        catch (_) {
            return [];
        }
        return [];
    }
    // ---- sqlite (read-only, via the already-loaded sql.js module) ----
    openSqlite() {
        const SQL = (0, database_1.getLoadedSqlJs)();
        if (!SQL)
            return null; // becomes available once discipline DB init loaded sql.js
        const dbPath = resolveConfiguredPath(this.config.dbPath);
        if (!dbPath)
            return null;
        try {
            const bytes = (0, fs_1.readFileSync)(dbPath);
            return new SQL.Database(bytes);
        }
        catch (_) {
            return null;
        }
    }
    sqliteRowToExternal(row, matchedBy) {
        if (!row || typeof row !== 'object')
            return null;
        const cfg = this.config;
        let firstName = '';
        let lastName = '';
        if (cfg.fullNameColumn && row[cfg.fullNameColumn] != null) {
            const split = splitFullName(String(row[cfg.fullNameColumn]));
            firstName = split.firstName;
            lastName = split.lastName;
        }
        else {
            firstName = String(row[cfg.firstNameColumn ?? ''] ?? '').trim();
            lastName = String(row[cfg.lastNameColumn ?? ''] ?? '').trim();
        }
        if (!firstName || !lastName)
            return null;
        const resultId = cfg.resultIdColumn ? row[cfg.resultIdColumn] : undefined;
        const externalId = resultId != null && String(resultId).trim()
            ? String(resultId).trim()
            : (matchedBy ? '' : '');
        const houseRaw = cfg.houseColumn ? row[cfg.houseColumn] : null;
        const yearRaw = cfg.yearColumn ? Number(row[cfg.yearColumn]) : NaN;
        return {
            provider: this.name,
            externalId: externalId || String(matchedBy ?? ''),
            firstName,
            lastName,
            house: typeof houseRaw === 'string' && houseRaw.trim() ? houseRaw.trim() : null,
            year: Number.isInteger(yearRaw) && yearRaw > 0 ? yearRaw : null,
            matchedBy
        };
    }
    resolveSqlite(pairs) {
        const db = this.openSqlite();
        if (!db)
            return null;
        try {
            const cfg = this.config;
            const table = String(cfg.table);
            const idColumns = (cfg.idColumns ?? []).filter(c => SQL_IDENTIFIER.test(String(c)));
            const clauses = [];
            const params = [];
            for (const col of idColumns) {
                for (const [, value] of pairs) {
                    clauses.push(`"${col}" = ?`);
                    params.push(value);
                }
            }
            if (cfg.resultIdColumn && SQL_IDENTIFIER.test(cfg.resultIdColumn)) {
                for (const [, value] of pairs) {
                    clauses.push(`"${cfg.resultIdColumn}" = ?`);
                    params.push(value);
                }
            }
            if (!clauses.length)
                return null;
            const stmt = db.prepare(`SELECT * FROM "${table}" WHERE ${clauses.join(' OR ')} LIMIT 1`);
            stmt.bind(params);
            let row = null;
            if (stmt.step())
                row = stmt.getAsObject();
            stmt.free();
            if (!row)
                return null;
            // Which identity matched? First ordered pair whose value appears in an id column.
            let matchedBy;
            let matchedValue = '';
            outer: for (const [key, value] of pairs) {
                for (const col of [...idColumns, ...(cfg.resultIdColumn ? [cfg.resultIdColumn] : [])]) {
                    if (row[col] != null && String(row[col]) === value) {
                        matchedBy = key;
                        matchedValue = value;
                        break outer;
                    }
                }
            }
            const ext = this.sqliteRowToExternal(row, matchedBy);
            if (ext && !ext.externalId)
                ext.externalId = matchedValue || pairs[0][1];
            if (ext && matchedBy)
                ext.matchedBy = matchedBy;
            return ext;
        }
        catch (_) {
            return null;
        }
        finally {
            try {
                db.close();
            }
            catch (_) { }
        }
    }
    listSqlite(limit) {
        const db = this.openSqlite();
        if (!db)
            return [];
        try {
            const cfg = this.config;
            const stmt = db.prepare(`SELECT * FROM "${String(cfg.table)}" LIMIT ?`);
            stmt.bind([limit]);
            const out = [];
            while (stmt.step()) {
                const row = stmt.getAsObject();
                const idCol = cfg.resultIdColumn ?? (cfg.idColumns ?? []).find(c => SQL_IDENTIFIER.test(String(c)));
                const ext = this.sqliteRowToExternal(row);
                if (ext) {
                    if (!ext.externalId && idCol && row[idCol] != null)
                        ext.externalId = String(row[idCol]);
                    if (ext.externalId)
                        out.push(ext);
                }
            }
            stmt.free();
            return out;
        }
        catch (_) {
            return [];
        }
        finally {
            try {
                db.close();
            }
            catch (_) { }
        }
    }
    // ---- JSON sources ----
    jsonEntriesFromObject(parsed) {
        if (Array.isArray(parsed))
            return parsed.map(data => ({ idHint: '', data }));
        if (parsed && typeof parsed === 'object') {
            if (Array.isArray(parsed.characters))
                return parsed.characters.map((data) => ({ idHint: '', data }));
            // A flat object of scalars is a single character record, not an id->record map.
            const values = Object.values(parsed);
            if (values.every(v => v === null || typeof v !== 'object')) {
                return [{ idHint: '', data: parsed }];
            }
            return Object.entries(parsed).map(([key, data]) => ({ idHint: key, data }));
        }
        return [];
    }
    jsonEntryToExternal(entry, matchedBy, matchedValue) {
        const cfg = this.config;
        const data = entry.data;
        if (!data || typeof data !== 'object')
            return null;
        let firstName = '';
        let lastName = '';
        if (cfg.fullNameField && data[cfg.fullNameField] != null) {
            const split = splitFullName(String(data[cfg.fullNameField]));
            firstName = split.firstName;
            lastName = split.lastName;
        }
        else {
            firstName = String(data[cfg.firstNameField ?? ''] ?? data.firstName ?? data.first ?? '').trim();
            lastName = String(data[cfg.lastNameField ?? ''] ?? data.lastName ?? data.last ?? '').trim();
        }
        if (!firstName || !lastName)
            return null;
        const resultId = cfg.resultIdField ? data[cfg.resultIdField] : undefined;
        const idFieldValue = cfg.idField ? data[cfg.idField] : undefined;
        const externalId = String((resultId != null && String(resultId).trim() ? resultId : undefined) ??
            (idFieldValue != null && String(idFieldValue).trim() ? idFieldValue : undefined) ??
            (matchedValue ?? '') ??
            entry.idHint ?? '').trim();
        if (!externalId)
            return null;
        const houseRaw = cfg.houseField ? data[cfg.houseField] : data.house;
        const yearRaw = Number(cfg.yearField ? data[cfg.yearField] : data.year);
        return {
            provider: this.name,
            externalId,
            firstName,
            lastName,
            house: typeof houseRaw === 'string' && houseRaw.trim() ? houseRaw.trim() : null,
            year: Number.isInteger(yearRaw) && yearRaw > 0 ? yearRaw : null,
            matchedBy
        };
    }
    jsonEntries() {
        const cfg = this.config;
        const type = this.sourceType();
        if (type === 'json_file') {
            const p = resolveConfiguredPath(cfg.path);
            if (!p)
                return [];
            return this.jsonEntriesFromObject(JSON.parse((0, fs_1.readFileSync)(p, 'utf8')));
        }
        if (type === 'json_dir') {
            const dir = resolveConfiguredPath(cfg.path) ?? '';
            if (!dir)
                return [];
            const out = [];
            for (const file of (0, fs_1.readdirSync)(dir)) {
                if (!file.endsWith('.json') || SKIP_FILES.has(file))
                    continue;
                try {
                    const parsed = JSON.parse((0, fs_1.readFileSync)((0, path_1.join)(dir, file), 'utf8'));
                    const stem = sanitizeExternalId(file.slice(0, -'.json'.length));
                    for (const entry of this.jsonEntriesFromObject(parsed)) {
                        out.push({ idHint: entry.idHint || stem, data: entry.data });
                    }
                }
                catch (_) { }
            }
            return out;
        }
        return [];
    }
    resolveJson(values, pairs) {
        const cfg = this.config;
        const entries = this.jsonEntries();
        const same = (a, b) => {
            if (a == null)
                return false;
            const sa = String(a);
            return sa === b || sa.toLowerCase() === b.toLowerCase();
        };
        for (const [key, value] of pairs) {
            for (const entry of entries) {
                const candidates = [];
                if (cfg.idField)
                    candidates.push(entry.data?.[cfg.idField]);
                if (cfg.resultIdField)
                    candidates.push(entry.data?.[cfg.resultIdField]);
                candidates.push(entry.idHint);
                if (candidates.some(c => same(c, value))) {
                    const ext = this.jsonEntryToExternal(entry, key, value);
                    if (ext)
                        return ext;
                }
            }
            void values;
        }
        return null;
    }
    listJson(limit) {
        const out = [];
        for (const entry of this.jsonEntries()) {
            const ext = this.jsonEntryToExternal(entry);
            if (ext)
                out.push(ext);
            if (out.length >= limit)
                break;
        }
        return out;
    }
}
exports.GenericCharacterProvider = GenericCharacterProvider;
function createProvider(name, config, applyDataDirOverride = true) {
    const override = applyDataDirOverride && typeof config?.characterProviderDataDir === 'string' && config.characterProviderDataDir.trim()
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
function createGenericProvider(config) {
    const genericConfig = (config?.characterProviderConfig ?? null);
    if (!genericConfig || typeof genericConfig !== 'object')
        return null;
    const identifiers = Array.isArray(config?.characterProviderIdentifiers) ? config.characterProviderIdentifiers : null;
    return new GenericCharacterProvider(genericConfig, identifiers);
}
let discoveredCache = null;
/**
 * Safe auto-discovery (auto mode only, cached 30s): sibling resource folders
 * matching *character* (excluding the known adapters) whose server/data
 * JSON files parse as characters in the per-account layout. Read-only.
 */
function discoverCharacterProviders() {
    if (discoveredCache && Date.now() - discoveredCache.at < 30000)
        return discoveredCache.providers;
    const providers = [];
    try {
        const resourcesDir = (0, path_1.join)(resourceRoot(), '..');
        const known = new Set(['academy-characters', 'hmp_characters']);
        for (const entry of (0, fs_1.readdirSync)(resourcesDir, { withFileTypes: true })) {
            if (!entry.isDirectory())
                continue;
            if (known.has(entry.name))
                continue;
            if (!/character/i.test(entry.name))
                continue;
            const providerName = entry.name.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
            const candidate = new JsonCharacterProvider(providerName, entry.name, undefined, undefined);
            try {
                if (candidate.available() && candidate.listAll(1).length > 0)
                    providers.push(candidate);
            }
            catch (_) { }
        }
    }
    catch (_) { }
    discoveredCache = { at: Date.now(), providers };
    return providers;
}
function resolveCharacterProvider(config) {
    const rawRequested = String(config?.characterProvider ?? 'auto').trim().toLowerCase();
    const requested = ['standalone', 'hmp_characters', 'academy_characters', 'generic'].includes(rawRequested)
        ? rawRequested
        : 'auto';
    if (requested === 'standalone') {
        return { mode: 'standalone', requested, provider: null, providers: [] };
    }
    if (requested !== 'auto') {
        const adapter = requested === 'generic'
            ? createGenericProvider(config)
            : createProvider(requested, config);
        const providers = adapter && adapter.available() ? [adapter] : [];
        return {
            mode: providers.length ? 'external' : 'external-unavailable',
            requested,
            provider: adapter,
            providers
        };
    }
    const providers = [];
    const seenDirs = new Set();
    const pushAdapter = (adapter) => {
        if (!adapter || !adapter.available())
            return;
        // Never expose the same physical data directory twice under two names.
        if (adapter instanceof JsonCharacterProvider) {
            const dir = adapter.dataDir();
            if (seenDirs.has(dir))
                return;
            seenDirs.add(dir);
        }
        providers.push(adapter);
    };
    // The data-dir override belongs to the selected provider: in auto mode
    // that is academy_characters (first in the chain), never every adapter.
    pushAdapter(createProvider('academy_characters', config, true));
    pushAdapter(createProvider('hmp_characters', config, false));
    for (const discovered of discoverCharacterProviders())
        pushAdapter(discovered);
    pushAdapter(createGenericProvider(config));
    return {
        mode: providers.length ? 'external' : 'standalone',
        requested,
        provider: providers[0] ?? null,
        providers
    };
}
/** The ordered chain of available external adapters for the current config. */
function getProviderChain(config) {
    return resolveCharacterProvider(config ?? currentConfig()).providers;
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
    return resolved.providers[0] ?? null;
}
