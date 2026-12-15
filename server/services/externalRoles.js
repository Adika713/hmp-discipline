"use strict";
/**
 * Read-only per-player external role/group lookup for `roleMapping`
 * auto-assignment (Phase: external -> internal discipline role mapping).
 *
 * Sources mirror the admin auto-discovery ecosystem (never written to):
 * sibling admin/role-ish resources (academy-ui and folders whose name
 * contains admin, perm, role, owner, or staff):
 * `data/permissions.json`, `data/roles.json`, `data/charroles.json`,
 * explicit admin/owner/staff list files, plus server-root
 * `data/` JSON files whose names contain admin/owner/staff
 * (explicit-list files) and any group-shaped fields on the runtime
 * player object itself.
 *
 * Map-form files (identifier -> role/group) contribute the recorded role
 * words; explicit list files (admins/owners/staff lists) contribute the
 * word implied by the list key (admins -> "admin", owners -> "owner",
 * staff -> "staff", ...). `config.serverAdmins` is deliberately NOT a
 * source here: that is the admin bypass, not an external role grant.
 *
 * Results are cached for 30s per resources directory; failures yield an
 * empty result (fail closed — no auto-assignment).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.clearExternalRoleMapCache = clearExternalRoleMapCache;
exports.collectExternalRolesFromParsed = collectExternalRolesFromParsed;
exports.readExternalRoleMap = readExternalRoleMap;
exports.externalRolesForIdentifiers = externalRolesForIdentifiers;
exports.externalRolesForPlayer = externalRolesForPlayer;
const fs_1 = require("fs");
const path_1 = require("path");
const adminDiscovery_1 = require("./adminDiscovery");
const RESOURCE_FILE_CANDIDATES = [
    'data/permissions.json',
    'data/roles.json',
    'data/charroles.json',
    'data/admins.json',
    'data/owners.json',
    'data/staff.json',
    'admins.json',
    'owners.json',
    'admin.json',
    'config.json',
    'config/admins.json',
    'config/owners.json',
    'config/permissions.json'
];
const LIST_KEYS = [
    { key: 'admins', synthesizedRole: 'admin' },
    { key: 'administrators', synthesizedRole: 'administrator' },
    { key: 'owners', synthesizedRole: 'owner' },
    { key: 'admin', synthesizedRole: 'admin' },
    { key: 'owner', synthesizedRole: 'owner' },
    { key: 'staff', synthesizedRole: 'staff' },
    { key: 'adminList', synthesizedRole: 'admin' },
    { key: 'ownerList', synthesizedRole: 'owner' },
    { key: 'adminsList', synthesizedRole: 'admin' },
    { key: 'ownersList', synthesizedRole: 'owner' },
    { key: 'adminIds', synthesizedRole: 'admin' },
    { key: 'ownerIds', synthesizedRole: 'owner' },
    { key: 'accountIds' },
    { key: 'identities' }
];
const IDENTIFIER_FIELDS = [
    'nickname', 'name', 'serverId', 'id', 'accountId', 'serial',
    'steam', 'steamId', 'discord', 'discordId', 'license', 'identifier'
];
const ROLE_VALUE_FIELDS = ['role', 'group', 'legacy', 'type'];
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_IDENTIFIERS = 1000;
const MAX_ROLES_PER_ID = 20;
const MAX_DEPTH = 4;
const CACHE_TTL_MS = 30000;
let cache = null;
function clearExternalRoleMapCache() {
    cache = null;
}
function addRoles(out, identifier, roles) {
    if (!(0, adminDiscovery_1.isIdentifierLike)(identifier))
        return;
    const key = String(identifier).trim().toLowerCase();
    const clean = [];
    for (const r of roles) {
        if (typeof r !== 'string')
            continue;
        const v = r.trim();
        if (v && v.length <= 128 && !clean.some(c => c.toLowerCase() === v.toLowerCase()))
            clean.push(v);
    }
    if (clean.length === 0)
        return;
    if (!out.has(key)) {
        if (out.size >= MAX_IDENTIFIERS)
            return;
        out.set(key, clean.slice(0, MAX_ROLES_PER_ID));
        return;
    }
    const existing = out.get(key);
    for (const v of clean) {
        if (existing.length >= MAX_ROLES_PER_ID)
            break;
        if (!existing.some(c => c.toLowerCase() === v.toLowerCase()))
            existing.push(v);
    }
}
function roleCandidatesOf(value) {
    const out = [];
    try {
        if (typeof value === 'string') {
            out.push(value);
        }
        else if (Array.isArray(value)) {
            for (const v of value)
                out.push(...roleCandidatesOf(v));
        }
        else if (value && typeof value === 'object') {
            for (const field of ROLE_VALUE_FIELDS) {
                const v = value[field];
                if (typeof v === 'string')
                    out.push(v);
                else if (Array.isArray(v))
                    for (const item of v)
                        if (typeof item === 'string')
                            out.push(item);
            }
            const plural = value.roles ?? value.groups;
            if (Array.isArray(plural))
                for (const item of plural)
                    if (typeof item === 'string')
                        out.push(item);
                    else if (typeof plural === 'string')
                        out.push(plural);
        }
    }
    catch (_) { }
    return out;
}
function identifierFieldsOf(value) {
    const out = [];
    try {
        if (value && typeof value === 'object') {
            for (const field of IDENTIFIER_FIELDS) {
                const v = value[field];
                if (typeof v === 'string' && v.trim() !== '')
                    out.push(v);
            }
            if (Array.isArray(value.identifiers)) {
                for (const entry of value.identifiers)
                    if (typeof entry === 'string')
                        out.push(entry);
            }
        }
    }
    catch (_) { }
    return out;
}
/**
 * Extract identifier -> external-role-words from one parsed JSON document.
 * `explicitKeysOnly` (server-root files) only honors list keys, matching
 * the admin discovery semantics.
 */
function collectExternalRolesFromParsed(parsed, explicitKeysOnly, out) {
    const walk = (value, depth) => {
        if (out.size >= MAX_IDENTIFIERS || depth > MAX_DEPTH)
            return;
        try {
            if (Array.isArray(value)) {
                for (const entry of value) {
                    if (entry && typeof entry === 'object') {
                        const roles = roleCandidatesOf(entry);
                        for (const id of identifierFieldsOf(entry))
                            addRoles(out, id, roles);
                    }
                }
                return;
            }
            if (!value || typeof value !== 'object')
                return;
            for (const { key, synthesizedRole } of LIST_KEYS) {
                const v = value[key];
                if (!synthesizedRole)
                    continue;
                if (typeof v === 'string')
                    addRoles(out, v, [synthesizedRole]);
                else if (Array.isArray(v)) {
                    for (const entry of v) {
                        if (typeof entry === 'string')
                            addRoles(out, entry, [synthesizedRole]);
                        else if (entry && typeof entry === 'object') {
                            const roles = roleCandidatesOf(entry);
                            if (roles.length === 0)
                                roles.push(synthesizedRole);
                            for (const id of identifierFieldsOf(entry))
                                addRoles(out, id, roles);
                        }
                    }
                }
                else if (v && typeof v === 'object') {
                    const roles = roleCandidatesOf(v);
                    if (roles.length === 0)
                        roles.push(synthesizedRole);
                    for (const id of identifierFieldsOf(v))
                        addRoles(out, id, roles);
                }
            }
            if (!explicitKeysOnly) {
                const listKeyNames = new Set(LIST_KEYS.map(l => l.key));
                for (const [key, entry] of Object.entries(value)) {
                    if (listKeyNames.has(key))
                        continue;
                    addRoles(out, key, roleCandidatesOf(entry));
                }
                for (const [key, entry] of Object.entries(value)) {
                    if (listKeyNames.has(key))
                        continue;
                    if (entry && typeof entry === 'object')
                        walk(entry, depth + 1);
                }
            }
        }
        catch (_) { }
    };
    walk(parsed, 0);
}
function readJsonCapped(file) {
    try {
        if (!(0, fs_1.existsSync)(file))
            return null;
        const st = (0, fs_1.statSync)(file);
        if (!st.isFile() || st.size > MAX_FILE_BYTES)
            return null;
        return JSON.parse((0, fs_1.readFileSync)(file, 'utf8'));
    }
    catch (_) {
        return null;
    }
}
function probeExternalFile(file, explicitKeysOnly, out) {
    try {
        const parsed = readJsonCapped(file);
        if (parsed === null)
            return;
        collectExternalRolesFromParsed(parsed, explicitKeysOnly, out);
    }
    catch (_) { }
}
/** Read (30s-cached) identifier -> external role words for a resources dir. */
function readExternalRoleMap(resourcesDir) {
    try {
        const nowMs = Date.now();
        if (cache && cache.resourcesDir === resourcesDir && nowMs - cache.at < CACHE_TTL_MS) {
            return cache.byIdentifier;
        }
        const out = new Map();
        if (resourcesDir && (0, fs_1.existsSync)(resourcesDir)) {
            let resourceNames = [];
            try {
                resourceNames = (0, fs_1.readdirSync)(resourcesDir, { withFileTypes: true })
                    .filter(e => e.isDirectory())
                    .map(e => e.name);
            }
            catch (_) {
                resourceNames = [];
            }
            for (const name of resourceNames) {
                const looksRoleish = /admin|perm|role|owner|staff/i.test(name) || name === 'academy-ui';
                if (!looksRoleish)
                    continue;
                for (const rel of RESOURCE_FILE_CANDIDATES) {
                    probeExternalFile((0, path_1.join)(resourcesDir, name, rel), false, out);
                }
            }
            const serverRoot = (0, path_1.join)(resourcesDir, '..');
            try {
                const dataDir = (0, path_1.join)(serverRoot, 'data');
                if ((0, fs_1.existsSync)(dataDir)) {
                    for (const entry of (0, fs_1.readdirSync)(dataDir, { withFileTypes: true })) {
                        if (!entry.isFile())
                            continue;
                        if (!/\.json$/i.test(entry.name))
                            continue;
                        if (!/admin|owner|staff/i.test(entry.name))
                            continue;
                        probeExternalFile((0, path_1.join)(dataDir, entry.name), true, out);
                    }
                }
            }
            catch (_) { }
        }
        cache = { at: nowMs, resourcesDir, byIdentifier: out };
        return out;
    }
    catch (_) {
        return new Map();
    }
}
function dedupeRoles(roles) {
    const out = [];
    for (const r of roles) {
        if (typeof r !== 'string')
            continue;
        const v = r.trim();
        if (v && !out.some(c => c.toLowerCase() === v.toLowerCase()))
            out.push(v);
    }
    return out;
}
/** External role words recorded for any of the given identifiers. */
function externalRolesForIdentifiers(resourcesDir, identifiers) {
    try {
        const map = readExternalRoleMap(resourcesDir);
        const out = [];
        for (const raw of identifiers || []) {
            if (typeof raw !== 'string' || raw.trim() === '')
                continue;
            const found = map.get(raw.trim().toLowerCase());
            if (found)
                out.push(...found);
        }
        return dedupeRoles(out);
    }
    catch (_) {
        return [];
    }
}
function playerGroupRoles(playerLike) {
    const out = [];
    try {
        if (!playerLike || typeof playerLike !== 'object')
            return out;
        const collect = (v) => {
            if (Array.isArray(v))
                v.forEach(collect);
            else if (typeof v === 'string' && v.trim() !== '')
                out.push(v.trim());
            else if (v && typeof v === 'object')
                out.push(...roleCandidatesOf(v));
        };
        collect(playerLike.groups);
        collect(playerLike.group);
        collect(playerLike.roles);
        collect(playerLike.role);
        collect(playerLike.serverGroups);
    }
    catch (_) { }
    return out;
}
/**
 * All external role/group words for a runtime player: recorded file roles
 * for any of the player's identifiers, plus group-shaped player fields.
 * `config.serverAdmins` is never consulted here.
 */
function externalRolesForPlayer(playerLike, resourcesDir) {
    try {
        const identifiers = (0, adminDiscovery_1.playerIdentifiers)(playerLike);
        try {
            const nick = String(playerLike?.nickname || playerLike?.name || '').trim();
            if (nick)
                identifiers.push(nick.toLowerCase());
        }
        catch (_) { }
        const fromFiles = externalRolesForIdentifiers(resourcesDir, identifiers);
        return dedupeRoles([...playerGroupRoles(playerLike), ...fromFiles]);
    }
    catch (_) {
        return [];
    }
}
