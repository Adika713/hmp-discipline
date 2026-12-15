"use strict";
/**
 * Read-only auto-detection of server admin/owner identifiers from sibling
 * resources and server-level config files.
 *
 * This module NEVER writes to any external file. It only stats/reads JSON
 * files whose resource directory name looks admin-related (admin, perm,
 * role, owner, staff — plus the known `academy-ui`) and a small set of
 * server-root config files. Every probe is defensive: unreadable,
 * oversized, or unparsable files are skipped silently. If nothing is
 * discovered the result is empty and callers fail closed (no auto-admin).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.isIdentifierLike = isIdentifierLike;
exports.extractAdminIdentifiers = extractAdminIdentifiers;
exports.discoverAdminIdentifiers = discoverAdminIdentifiers;
exports.playerIdentifiers = playerIdentifiers;
const fs_1 = require("fs");
const path_1 = require("path");
const ADMIN_WORDS = new Set([
    'admin', 'administrator', 'administrators', 'owner', 'owners', 'root',
    'superadmin', 'headadmin', 'server-admin', 'serveradmin',
    'igazgató', 'tulajdonos', 'tulaj'
]);
const LIST_KEYS = [
    'admins', 'administrators', 'owners', 'admin', 'owner', 'staff',
    'adminList', 'ownerList', 'adminsList', 'ownersList'
];
const IDENTIFIER_FIELDS = [
    'nickname', 'name', 'serverId', 'id', 'accountId',
    'steam', 'steamId', 'discord', 'discordId', 'license', 'identifier'
];
const RESOURCE_FILE_CANDIDATES = [
    'data/permissions.json',
    'data/roles.json',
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
const SERVER_ROOT_CANDIDATES = [
    'admins.json',
    'owners.json',
    'server.json',
    'config.json',
    'config/admins.json',
    'config/owners.json'
];
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_IDENTIFIERS = 1000;
const MAX_DEPTH = 4;
function isIdentifierLike(value) {
    if (typeof value !== 'string')
        return false;
    const s = value.trim();
    if (s.length === 0 || s.length > 128)
        return false;
    if (/\s/.test(s))
        return false;
    if (/[\/\\{}[\]"',;]/.test(s))
        return false;
    return true;
}
function isAdminishString(value) {
    return typeof value === 'string' && ADMIN_WORDS.has(value.trim().toLowerCase());
}
function isAdminishValue(value, depth) {
    try {
        if (typeof value === 'string')
            return isAdminishString(value);
        if (Array.isArray(value))
            return value.some(v => isAdminishString(v));
        if (value && typeof value === 'object' && depth < MAX_DEPTH) {
            if (value.admin === true || value.owner === true || value.isAdmin === true || value.isOwner === true)
                return true;
            for (const key of ['role', 'roles', 'group', 'groups', 'legacy', 'type', 'level']) {
                if (isAdminishValue(value[key], depth + 1))
                    return true;
            }
        }
    }
    catch (_) { }
    return false;
}
function accept(out, value) {
    if (out.size >= MAX_IDENTIFIERS)
        return 0;
    if (!isIdentifierLike(value))
        return 0;
    const id = String(value).trim().toLowerCase();
    if (out.has(id))
        return 0;
    out.add(id);
    return 1;
}
function collectIdentifierFields(obj, out) {
    let added = 0;
    try {
        if (!obj || typeof obj !== 'object')
            return 0;
        for (const field of IDENTIFIER_FIELDS) {
            added += accept(out, obj[field]);
        }
        if (Array.isArray(obj.identifiers)) {
            for (const entry of obj.identifiers)
                added += accept(out, entry);
        }
    }
    catch (_) { }
    return added;
}
function collectFromList(list, out) {
    let added = 0;
    for (const entry of list) {
        if (typeof entry === 'string')
            added += accept(out, entry);
        else if (entry && typeof entry === 'object')
            added += collectIdentifierFields(entry, out);
    }
    return added;
}
/**
 * Extract admin/owner identifiers from one parsed JSON document.
 * `explicitKeysOnly` (server-root files) only honors admins/owners-style
 * top-level keys; resource files may also use the nickname->role map form.
 */
function extractAdminIdentifiers(parsed, explicitKeysOnly = false, out = new Set()) {
    let added = 0;
    const walk = (value, depth) => {
        if (added >= MAX_IDENTIFIERS || depth > MAX_DEPTH)
            return;
        try {
            if (Array.isArray(value)) {
                added += collectFromList(value, out);
                return;
            }
            if (!value || typeof value !== 'object')
                return;
            for (const key of LIST_KEYS) {
                const v = value[key];
                if (typeof v === 'string')
                    added += accept(out, v);
                else if (Array.isArray(v))
                    added += collectFromList(v, out);
                else if (v && typeof v === 'object')
                    added += collectIdentifierFields(v, out);
            }
            if (!explicitKeysOnly) {
                // Map form: identifier -> role/group (academy-ui permissions/roles style).
                for (const [key, entry] of Object.entries(value)) {
                    if (LIST_KEYS.includes(key))
                        continue;
                    if (isAdminishValue(entry, 0))
                        added += accept(out, key);
                }
                // Nested containers (e.g. { data: { ... } }) — recurse one level at a time.
                for (const [key, entry] of Object.entries(value)) {
                    if (LIST_KEYS.includes(key))
                        continue;
                    if (entry && typeof entry === 'object')
                        walk(entry, depth + 1);
                }
            }
        }
        catch (_) { }
    };
    walk(parsed, 0);
    return added;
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
function probeFile(file, label, explicitKeysOnly, out, sources) {
    try {
        const parsed = readJsonCapped(file);
        if (parsed === null)
            return;
        const before = out.size;
        extractAdminIdentifiers(parsed, explicitKeysOnly, out);
        const entries = out.size - before;
        if (entries > 0)
            sources.push({ source: label, entries });
    }
    catch (_) { }
}
/**
 * Scan `resourcesDir` (the folder containing all resource folders) for
 * admin/owner identifiers. Read-only; returns an empty set when nothing
 * usable is found (fail closed).
 */
function discoverAdminIdentifiers(resourcesDir) {
    const identifiers = new Set();
    const sources = [];
    try {
        if (!resourcesDir || !(0, fs_1.existsSync)(resourcesDir))
            return { identifiers, sources };
        let resourceNames = [];
        try {
            resourceNames = (0, fs_1.readdirSync)(resourcesDir, { withFileTypes: true })
                .filter(e => e.isDirectory())
                .map(e => e.name);
        }
        catch (_) {
            return { identifiers, sources };
        }
        for (const name of resourceNames) {
            const looksAdminish = /admin|perm|role|owner|staff/i.test(name) || name === 'academy-ui';
            if (!looksAdminish)
                continue;
            for (const rel of RESOURCE_FILE_CANDIDATES) {
                probeFile((0, path_1.join)(resourcesDir, name, rel), `${name}/${rel}`, false, identifiers, sources);
            }
        }
        const serverRoot = (0, path_1.join)(resourcesDir, '..');
        for (const rel of SERVER_ROOT_CANDIDATES) {
            probeFile((0, path_1.join)(serverRoot, rel), `server-root/${rel}`, true, identifiers, sources);
        }
    }
    catch (_) { }
    return { identifiers, sources };
}
/**
 * All identifier-shaped fields a runtime player object may expose,
 * lowercased for case-insensitive comparison against discovered sets.
 * Missing fields are simply skipped; this never calls any runtime API.
 */
function playerIdentifiers(playerLike) {
    const out = [];
    try {
        if (!playerLike || typeof playerLike !== 'object')
            return out;
        const fields = [...IDENTIFIER_FIELDS, 'discordId'];
        for (const field of fields) {
            const v = playerLike[field];
            if (typeof v === 'string' && v.trim() !== '')
                out.push(v.trim().toLowerCase());
        }
        if (Array.isArray(playerLike.identifiers)) {
            for (const entry of playerLike.identifiers) {
                if (typeof entry === 'string' && entry.trim() !== '')
                    out.push(entry.trim().toLowerCase());
            }
        }
    }
    catch (_) { }
    return out;
}
