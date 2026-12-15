"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BUILT_IN_ROLE_IDS = void 0;
exports.generateId = generateId;
exports.generateCaseNumber = generateCaseNumber;
exports.now = now;
exports.sanitizeString = sanitizeString;
exports.validateEmail = validateEmail;
exports.hashSecret = hashSecret;
exports.verifySecret = verifySecret;
exports.createSuccessResponse = createSuccessResponse;
exports.createErrorResponse = createErrorResponse;
exports.paginate = paginate;
exports.clamp = clamp;
exports.deepClone = deepClone;
exports.omit = omit;
exports.pick = pick;
exports.sleep = sleep;
exports.retry = retry;
exports.formatTimestamp = formatTimestamp;
exports.parseTimestamp = parseTimestamp;
exports.getDefaultConfig = getDefaultConfig;
exports.mergeConfig = mergeConfig;
exports.createNotification = createNotification;
exports.hasPermission = hasPermission;
exports.isServerAdminOrOwner = isServerAdminOrOwner;
exports.hasRole = hasRole;
exports.getRolePermissions = getRolePermissions;
exports.combinePermissions = combinePermissions;
exports.normalizeAdminRoleKeywords = normalizeAdminRoleKeywords;
exports.normalizeCustomRoles = normalizeCustomRoles;
exports.resolveExternalRoleMapping = resolveExternalRoleMapping;
exports.validateCaseInput = validateCaseInput;
exports.validateWitnessInput = validateWitnessInput;
exports.collectCaseParticipants = collectCaseParticipants;
exports.selectBroadcastRecipients = selectBroadcastRecipients;
exports.validateCharacterInput = validateCharacterInput;
const constants_1 = require("./constants");
function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}
function generateId() {
    return generateUUID();
}
function generateCaseNumber() {
    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
    return `DISC-${year}${month}${day}-${random}`;
}
function now() {
    return Date.now();
}
function sanitizeString(input, maxLength) {
    return input.trim().slice(0, maxLength);
}
function validateEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
}
function hashSecret(secret) {
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(secret).digest('hex');
}
function verifySecret(secret, hash) {
    return hashSecret(secret) === hash;
}
function createSuccessResponse(data, message) {
    return { success: true, data, message };
}
function createErrorResponse(error, code) {
    return code ? { success: false, error, code } : { success: false, error };
}
function paginate(items, page, pageSize) {
    const total = items.length;
    const totalPages = Math.ceil(total / pageSize);
    const start = (page - 1) * pageSize;
    const end = start + pageSize;
    return {
        data: items.slice(start, end),
        total,
        page,
        pageSize,
        totalPages
    };
}
function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}
function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
}
function omit(obj, keys) {
    const result = { ...obj };
    keys.forEach(key => delete result[key]);
    return result;
}
function pick(obj, keys) {
    const result = {};
    keys.forEach(key => { if (key in obj)
        result[key] = obj[key]; });
    return result;
}
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
function retry(fn, retries = 3, delay = 1000) {
    return fn().catch(err => {
        if (retries <= 0)
            throw err;
        return sleep(delay).then(() => retry(fn, retries - 1, delay * 2));
    });
}
function formatTimestamp(timestamp) {
    return new Date(timestamp).toISOString();
}
function parseTimestamp(timestamp) {
    const parsed = typeof timestamp === 'string' ? Date.parse(timestamp) : timestamp;
    return isNaN(parsed) ? Date.now() : parsed;
}
function getDefaultConfig() {
    return {
        database: {
            // Relative to the resource root (see resolveDatabasePath in
            // server/database). Bare/legacy filenames are still honored.
            filename: 'data/hmp-hogwarts-discipline.db',
            enableWAL: true,
            busyTimeout: 5000,
            migrationsTable: 'schema_migrations'
        },
        server: {
            port: 27015,
            host: '0.0.0.0',
            resourceName: 'hmp-hogwarts-discipline'
        },
        ui: {
            enabled: true,
            defaultPage: 'dashboard',
            theme: 'system',
            language: 'hu',
            requestTimeoutMs: 30000
        },
        locale: 'hu',
        serverAdmins: [],
        serverAdminGroups: [],
        adminRoleKeywords: [...constants_1.DEFAULT_ADMIN_ROLE_KEYWORDS],
        roleMapping: {},
        roleMappingAutoAssign: false,
        customRoles: [],
        characterProvider: 'auto',
        characterProviderConfig: null,
        characterProviderIdentifiers: null,
        broadcast: {
            enabled: true
        },
        integrations: {
            discord: {
                enabled: false,
                webhookUrl: '',
                events: []
            },
            externalCharacter: {
                enabled: false,
                resourceName: '',
                exportName: ''
            }
        },
        adminBootstrapSecret: '',
        logLevel: 'info'
    };
}
function mergeConfig(defaultConfig, userConfig) {
    return deepMerge(defaultConfig, userConfig);
}
function deepMerge(target, source) {
    const result = { ...target };
    for (const key of Object.keys(source)) {
        const sourceValue = source[key];
        const targetValue = target[key];
        if (isObject(sourceValue) && isObject(targetValue)) {
            result[key] = deepMerge(targetValue, sourceValue);
        }
        else if (sourceValue !== undefined) {
            result[key] = sourceValue;
        }
    }
    return result;
}
function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function createNotification(type, title, message, duration = 5000, action) {
    return {
        id: generateId(),
        type,
        title,
        message,
        duration,
        action
    };
}
function hasPermission(permissions, required) {
    const requiredPerms = Array.isArray(required) ? required : [required];
    return requiredPerms.every(p => permissions.includes(p) || permissions.includes('discipline.admin.*'));
}
/**
 * Server-level admin/owner detection (pure, player-like object + config).
 * Checks, in order: explicit native-ish boolean fields if the runtime ever
 * exposes them, config serverAdmins identifiers (serverId/id/accountId/
 * nickname/name, case-insensitive), config serverAdminGroups against any
 * group/role-shaped player fields, and well-known admin group names.
 * Returns false on any error.
 */
function isServerAdminOrOwner(playerLike, configLike) {
    try {
        if (!playerLike || typeof playerLike !== 'object')
            return false;
        if (playerLike.isAdmin === true || playerLike.isOwner === true || playerLike.admin === true || playerLike.owner === true) {
            return true;
        }
        const identifiers = [playerLike.serverId, playerLike.id, playerLike.accountId, playerLike.nickname, playerLike.name]
            .filter(v => v !== null && v !== undefined && String(v).trim() !== '')
            .map(v => String(v).trim().toLowerCase());
        const admins = Array.isArray(configLike?.serverAdmins) ? configLike.serverAdmins : [];
        if (admins.some((a) => identifiers.includes(String(a).trim().toLowerCase()))) {
            return true;
        }
        const groups = [];
        const collect = (v) => {
            if (Array.isArray(v))
                v.forEach(collect);
            else if (typeof v === 'string' && v.trim() !== '')
                groups.push(v.trim().toLowerCase());
        };
        collect(playerLike.groups);
        collect(playerLike.group);
        collect(playerLike.roles);
        collect(playerLike.role);
        collect(playerLike.serverGroups);
        const adminGroups = Array.isArray(configLike?.serverAdminGroups)
            ? configLike.serverAdminGroups.map((g) => String(g).trim().toLowerCase())
            : [];
        if (groups.some(g => adminGroups.includes(g)))
            return true;
        if (groups.some(g => ['admin', 'administrator', 'owner', 'server-admin', 'serveradmin'].includes(g)))
            return true;
        return false;
    }
    catch (error) {
        console.error('[hmp-hogwarts-discipline] isServerAdminOrOwner failed:', error);
        return false;
    }
}
function hasRole(roles, required) {
    const requiredRoles = Array.isArray(required) ? required : [required];
    return requiredRoles.some(r => roles.includes(r));
}
function getRolePermissions(role) {
    const rolePermissions = constants_1.DISCIPLINE_CONSTANTS.ROLE_PERMISSIONS[role];
    return rolePermissions || [];
}
function combinePermissions(roles) {
    const permissions = new Set();
    for (const role of roles) {
        const rolePerms = getRolePermissions(role);
        rolePerms.forEach(p => permissions.add(p));
    }
    return Array.from(permissions);
}
exports.BUILT_IN_ROLE_IDS = Object.values(constants_1.DISCIPLINE_CONSTANTS.ROLES);
/**
 * Normalize the `adminRoleKeywords` config value. A provided array is used
 * as-is (trimmed/lowercased/deduped; an empty array stays empty so
 * word-based detection is disabled while discovery remains fail-closed).
 * Anything else falls back to the default keyword list.
 */
function normalizeAdminRoleKeywords(input) {
    if (!Array.isArray(input))
        return [...constants_1.DEFAULT_ADMIN_ROLE_KEYWORDS];
    const out = [];
    const seen = new Set();
    for (const v of input) {
        if (typeof v !== 'string')
            continue;
        const w = v.trim().toLowerCase();
        if (w && !seen.has(w)) {
            seen.add(w);
            out.push(w);
        }
    }
    return out;
}
/**
 * Validate/normalize `customRoles` config entries (pure part: shape, id
 * validity, built-in collisions, duplicates). Permission-string validation
 * against the seeded permissions table happens at seed time in the
 * CharacterService (unknown strings are skipped with a warning).
 */
function normalizeCustomRoles(input) {
    const warnings = [];
    const roles = [];
    if (input === undefined || input === null)
        return { roles, warnings };
    if (!Array.isArray(input)) {
        warnings.push('customRoles must be an array; ignoring config value');
        return { roles, warnings };
    }
    const seen = new Set();
    for (const entry of input) {
        if (!entry || typeof entry !== 'object') {
            warnings.push('customRoles entry ignored (not an object)');
            continue;
        }
        const e = entry;
        const id = typeof e.id === 'string' ? e.id.trim().toLowerCase() : '';
        if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) {
            warnings.push(`customRoles entry ignored (invalid id: ${String(e.id ?? '')})`);
            continue;
        }
        if (exports.BUILT_IN_ROLE_IDS.includes(id)) {
            warnings.push(`customRoles entry ignored (id '${id}' collides with a built-in role and cannot be redefined)`);
            continue;
        }
        if (seen.has(id)) {
            warnings.push(`customRoles entry ignored (duplicate id '${id}')`);
            continue;
        }
        seen.add(id);
        const labels = {};
        if (e.labels && typeof e.labels === 'object') {
            if (typeof e.labels.hu === 'string' && e.labels.hu.trim() !== '')
                labels.hu = e.labels.hu.trim().slice(0, 100);
            if (typeof e.labels.en === 'string' && e.labels.en.trim() !== '')
                labels.en = e.labels.en.trim().slice(0, 100);
        }
        const permissions = [];
        if (Array.isArray(e.permissions)) {
            for (const p of e.permissions) {
                if (typeof p === 'string' && p.trim() !== '' && !permissions.includes(p.trim()))
                    permissions.push(p.trim());
            }
        }
        roles.push({
            id,
            labels,
            permissions,
            description: typeof e.description === 'string' && e.description.trim() !== '' ? e.description.trim().slice(0, 500) : undefined,
            hierarchyLevel: typeof e.hierarchyLevel === 'number' && Number.isFinite(e.hierarchyLevel) ? Math.trunc(e.hierarchyLevel) : undefined
        });
    }
    return { roles, warnings };
}
/**
 * Resolve external role/group names through `roleMapping` (pure).
 * Keys and values are matched case-insensitively; results are deduped by
 * internal role id. Validation that the internal id exists (built-in or
 * custom DB role) happens in the caller.
 */
function resolveExternalRoleMapping(externalRoles, mapping) {
    const out = [];
    if (!mapping || typeof mapping !== 'object')
        return out;
    const normalized = new Map();
    for (const [k, v] of Object.entries(mapping)) {
        if (typeof v !== 'string')
            continue;
        const key = String(k).trim().toLowerCase();
        const val = v.trim().toLowerCase();
        if (key && val && !normalized.has(key))
            normalized.set(key, val);
    }
    if (normalized.size === 0)
        return out;
    const seenInternal = new Set();
    for (const raw of externalRoles || []) {
        if (typeof raw !== 'string')
            continue;
        const external = raw.trim();
        const internal = normalized.get(external.toLowerCase());
        if (internal && !seenInternal.has(internal)) {
            seenInternal.add(internal);
            out.push({ external, internal });
        }
    }
    return out;
}
function validateCaseInput(data) {
    const errors = [];
    if (!data.title || data.title.trim().length === 0) {
        errors.push('Case title is required');
    }
    else if (data.title.length > constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CASE_TITLE_LENGTH) {
        errors.push(`Case title must be ${constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CASE_TITLE_LENGTH} characters or less`);
    }
    if (!data.description || data.description.trim().length === 0) {
        errors.push('Case description is required');
    }
    else if (data.description.length > constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CASE_DESCRIPTION_LENGTH) {
        errors.push(`Case description must be ${constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CASE_DESCRIPTION_LENGTH} characters or less`);
    }
    if (!data.caseType || !Object.values(constants_1.DISCIPLINE_CONSTANTS.CASE_TYPES).includes(data.caseType)) {
        errors.push('Valid case type is required');
    }
    if (!data.subjectCharacterId || data.subjectCharacterId.trim().length === 0) {
        errors.push('Subject character is required');
    }
    return { valid: errors.length === 0, errors };
}
function validateWitnessInput(data) {
    const errors = [];
    if (!data.statement || data.statement.trim().length === 0) {
        errors.push('Witness statement is required');
    }
    else if (data.statement.length > constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_WITNESS_STATEMENT_LENGTH) {
        errors.push(`Witness statement must be ${constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_WITNESS_STATEMENT_LENGTH} characters or less`);
    }
    if (!data.caseId || data.caseId.trim().length === 0) {
        errors.push('Case ID is required');
    }
    if (!data.witnessCharacterId || data.witnessCharacterId.trim().length === 0) {
        errors.push('Witness character ID is required');
    }
    return { valid: errors.length === 0, errors };
}
function collectCaseParticipants(caseRecord, witnessCharacterIds = [], extraIds = []) {
    const seen = new Set();
    const add = (id) => {
        if (id)
            seen.add(id);
    };
    add(caseRecord?.reportedBy);
    add(caseRecord?.subjectCharacterId);
    add(caseRecord?.assignedTo);
    (witnessCharacterIds || []).forEach(add);
    (extraIds || []).forEach(add);
    return Array.from(seen);
}
function selectBroadcastRecipients(players, participantIds, getCharacterId, canRead) {
    const participants = new Set(participantIds || []);
    return (players || []).filter((player) => {
        const characterId = getCharacterId(player);
        return !!characterId && participants.has(characterId) && canRead(player, characterId);
    });
}
function validateCharacterInput(data) {
    const errors = [];
    if (!data.firstName || data.firstName.trim().length === 0) {
        errors.push('First name is required');
    }
    else if (data.firstName.length > constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_NAME_LENGTH) {
        errors.push(`First name must be ${constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_NAME_LENGTH} characters or less`);
    }
    if (!data.lastName || data.lastName.trim().length === 0) {
        errors.push('Last name is required');
    }
    else if (data.lastName.length > constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_NAME_LENGTH) {
        errors.push(`Last name must be ${constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_NAME_LENGTH} characters or less`);
    }
    if (data.bio && data.bio.length > constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_BIO_LENGTH) {
        errors.push(`Bio must be ${constants_1.DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_BIO_LENGTH} characters or less`);
    }
    return { valid: errors.length === 0, errors };
}
