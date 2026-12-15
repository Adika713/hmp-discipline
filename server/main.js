"use strict";
/// <reference path="./arcanemp-server.d.ts" />
Object.defineProperty(exports, "__esModule", { value: true });
const path_1 = require("path");
const fs_1 = require("fs");
const database_1 = require("./database");
const config_1 = require("./config");
const services_1 = require("./services");
const characterProvider_1 = require("./services/characterProvider");
const adminDiscovery_1 = require("./services/adminDiscovery");
const externalRoles_1 = require("./services/externalRoles");
const constants_1 = require("../shared/constants");
const utils_1 = require("../shared/utils");
const locales_1 = require("../shared/locales");
console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Server script loading...`);
let characterService;
let caseService;
let witnessService;
let auditService;
let permissionService;
let adminService;
let isInitialized = false;
async function initialize() {
    if (isInitialized)
        return;
    try {
        const configManager = (0, config_1.initializeConfigManager)(null);
        const config = configManager.getAll();
        const dbPath = config.database.filename;
        // Migrations ship inside the resource; resolve relative to this file so
        // the server working directory / folder name do not matter.
        let migrationsPath = (0, path_1.join)(__dirname, '..', 'migrations');
        if (!(0, fs_1.existsSync)(migrationsPath)) {
            migrationsPath = (0, path_1.join)(process.cwd(), 'resources', constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME, 'migrations');
        }
        console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Migrations path: ${migrationsPath}`);
        const dbManager = await (0, database_1.initializeDatabase)({ filename: dbPath }, migrationsPath);
        (0, config_1.initializeConfigManager)(dbManager);
        characterService = new services_1.CharacterService(dbManager);
        caseService = new services_1.CaseService(dbManager);
        witnessService = new services_1.WitnessService(dbManager);
        auditService = new services_1.AuditService(dbManager);
        permissionService = new services_1.PermissionService(dbManager);
        adminService = new services_1.AdminService(dbManager);
        // Config-defined custom roles: seed/refresh their DB rows + permission
        // links (built-ins cannot be redefined; unknown permission strings are
        // skipped with a warning). No-op when customRoles is empty (default).
        try {
            const seededCustom = permissionService.seedCustomRoles(config.customRoles);
            for (const warning of seededCustom.warnings) {
                console.warn(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] customRoles: ${warning}`);
            }
            if (seededCustom.seeded.length) {
                console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Custom roles seeded from config: ${seededCustom.seeded.join(', ')}`);
            }
        }
        catch (customRoleError) {
            console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Custom role seeding failed:`, customRoleError);
        }
        // External character provider (auto-detected per characterProvider
        // config). Mirroring is repeatable and load-order independent: events
        // and lazy linking keep rows fresh even if the provider starts later.
        try {
            const resolved = (0, characterProvider_1.resolveCharacterProvider)(config);
            if (resolved.providers.length) {
                const mirrored = characterService.syncExternalCharacters(500, true);
                console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] External character provider active: ${resolved.providers.map(p => p.name).join(' + ')} (characterProvider=${resolved.requested}); mirrored ${mirrored} characters`);
            }
            else if (resolved.mode === 'external-unavailable') {
                console.warn(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characterProvider='${resolved.requested}' is configured but no usable external source was found; players link via fallback identities until a provider resolves`);
            }
            else {
                console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Standalone/fallback character mode (characterProvider=${resolved.requested}, no external provider detected)`);
            }
        }
        catch (providerError) {
            console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] External character provider init failed:`, providerError);
        }
        // Admin auto-detection summary (read-only discovery of ecosystem admin
        // files; config serverAdmins is unioned in at check time). Logs source
        // names and entry counts only — never player identifiers.
        try {
            const resourcesDir = (0, path_1.join)(__dirname, '..', '..');
            const discovered = (0, adminDiscovery_1.discoverAdminIdentifiers)(resourcesDir, config.adminRoleKeywords);
            const configAdminCount = Array.isArray(config.serverAdmins) ? config.serverAdmins.length : 0;
            if (discovered.sources.length) {
                const detail = discovered.sources.map(s => `${s.source} (${s.entries})`).join(', ');
                console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Admin auto-detection: ${detail}; total discovered identifiers: ${discovered.identifiers.size}; config serverAdmins entries: ${configAdminCount} (union)`);
            }
            else {
                console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Admin auto-detection: no discovered admin sources (fail-closed; config serverAdmins entries: ${configAdminCount})`);
            }
        }
        catch (adminDetectError) {
            console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Admin auto-detection failed (fail-closed):`, adminDetectError);
        }
        isInitialized = true;
        console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Initialized successfully`);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Initialization failed:`, error);
        throw error;
    }
}
function getCharacterForPlayer(player) {
    if (player.disciplineCharacterId) {
        const character = characterService.findById(player.disciplineCharacterId);
        if (character)
            return character;
    }
    return linkPlayerCharacter(player);
}
function getPlayerPermissions(player) {
    if (!player.disciplineCharacterId)
        return [];
    return permissionService.getEffectivePermissions(player.disciplineCharacterId);
}
function getLocale() {
    try {
        return (0, locales_1.getLocaleFromConfig)((0, config_1.getConfigManager)().getAll());
    }
    catch (_) {
        return 'hu';
    }
}
function permDenied() {
    return (0, utils_1.createErrorResponse)((0, locales_1.t)('insufficient_permissions', getLocale()), 'insufficient_permissions');
}
// --- Role management (Permissions page + /discipline role chat commands) ---
// Server-authoritative: every entry point re-checks permissions here
// (checkPermission already includes the server-admin/owner bypass), resolves
// the target character by ID or name, validates the role against the five
// built-in roles plus any config-defined custom roles, and audits changes.
const KNOWN_ROLE_NAMES = ['student', 'prefect', 'professor', 'headmaster', 'administrator'];
function normalizeRoleName(value) {
    return String(value ?? '').trim().toLowerCase();
}
/** Built-ins + configured custom roles + any role row present in the DB catalog. */
function knownRoleNames() {
    const names = new Set(KNOWN_ROLE_NAMES);
    try {
        const config = safeConfig();
        for (const r of (0, utils_1.normalizeCustomRoles)(config?.customRoles).roles)
            names.add(r.id);
    }
    catch (_) { }
    try {
        for (const r of permissionService.listRoles())
            names.add(String(r.name).toLowerCase());
    }
    catch (_) { }
    return [...names];
}
function isKnownRoleName(value) {
    return knownRoleNames().includes(value);
}
function resolveRoleTarget(input) {
    return caseService.resolveCharacterReferenceForRoles(input);
}
function roleTargetError(error) {
    const msg = error instanceof Error ? error.message : '';
    if (/character not found/i.test(msg) || /character is required/i.test(msg)) {
        return (0, utils_1.createErrorResponse)((0, locales_1.t)('character_not_found', getLocale()));
    }
    return (0, utils_1.createErrorResponse)((0, locales_1.localizeMessage)(msg || (0, locales_1.t)('character_not_found', getLocale()), getLocale()));
}
function sanitizeRoleReason(value) {
    const reason = String(value ?? '').trim();
    return reason ? reason.slice(0, 500) : undefined;
}
function buildRoleOverview(player, target) {
    const assignments = characterService.getRoles(target.id);
    const serverAdmin = isServerAdminOrOwner(player);
    const isSelf = target.id === (getCharacterForPlayer(player)?.id || '');
    return {
        character: {
            id: target.id,
            firstName: target.firstName,
            lastName: target.lastName,
            house: target.house,
            year: target.year,
            isActive: target.isActive
        },
        roles: assignments.map(a => a.role),
        assignments,
        effectivePermissions: serverAdmin && isSelf
            ? Object.values(constants_1.DISCIPLINE_CONSTANTS.PERMISSIONS)
            : permissionService.getEffectivePermissions(target.id),
        catalog: permissionService.listRoles(),
        viewer: {
            isAdmin: serverAdmin,
            isSelf,
            canView: checkPermission(player, 'discipline.permission.view'),
            canGrant: checkPermission(player, 'discipline.permission.grant'),
            canRevoke: checkPermission(player, 'discipline.permission.revoke')
        }
    };
}
function auditRoleChange(action, actor, target, role, reason) {
    try {
        auditService.log({
            action,
            actorId: actor.id,
            actorName: `${actor.firstName} ${actor.lastName}`,
            targetType: 'character',
            targetId: target.id,
            targetName: `${target.firstName} ${target.lastName}`,
            details: { role, characterId: target.id, reason: reason || null },
            ipAddress: null,
            userAgent: null
        });
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] auditRoleChange(${action}) failed:`, error);
    }
}
function grantRoleToTarget(player, actor, targetInput, roleRaw, reasonRaw) {
    const role = normalizeRoleName(roleRaw);
    const known = knownRoleNames();
    if (!known.includes(role)) {
        return { ok: false, response: (0, utils_1.createErrorResponse)((0, locales_1.t)('role_invalid', getLocale(), { roles: known.join(', ') }), 'invalid_role') };
    }
    let target;
    try {
        target = resolveRoleTarget(targetInput);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] role target resolution failed:`, error instanceof Error ? error.message : error);
        return { ok: false, response: roleTargetError(error) };
    }
    const reason = sanitizeRoleReason(reasonRaw);
    const alreadyAssigned = characterService.hasRole(target.id, role);
    if (!alreadyAssigned) {
        permissionService.assignRole(target.id, role, actor.id, undefined, reason);
        auditRoleChange('role_assigned', actor, target, role, reason);
        if (target.id === actor.id) {
            try {
                setPlayerExpandos(player, target);
            }
            catch (_) { }
        }
    }
    return { ok: true, alreadyAssigned, overview: buildRoleOverview(player, target) };
}
function revokeRoleFromTarget(player, actor, targetInput, roleRaw, reasonRaw) {
    const role = normalizeRoleName(roleRaw);
    const known = knownRoleNames();
    if (!known.includes(role)) {
        return { ok: false, response: (0, utils_1.createErrorResponse)((0, locales_1.t)('role_invalid', getLocale(), { roles: known.join(', ') }), 'invalid_role') };
    }
    let target;
    try {
        target = resolveRoleTarget(targetInput);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] role target resolution failed:`, error instanceof Error ? error.message : error);
        return { ok: false, response: roleTargetError(error) };
    }
    const reason = sanitizeRoleReason(reasonRaw);
    const wasAssigned = characterService.hasRole(target.id, role);
    if (wasAssigned && role === 'administrator' && permissionService.countRoleHolders('administrator') <= 1) {
        return { ok: false, response: (0, utils_1.createErrorResponse)((0, locales_1.t)('cannot_remove_last_administrator', getLocale()), 'last_administrator') };
    }
    const revoked = wasAssigned ? permissionService.revokeRole(target.id, role) : false;
    if (revoked) {
        auditRoleChange('role_revoked', actor, target, role, reason);
        if (target.id === actor.id) {
            try {
                setPlayerExpandos(player, target);
            }
            catch (_) { }
        }
    }
    return { ok: true, wasAssigned: revoked, overview: buildRoleOverview(player, target) };
}
// Optional ecosystem integration: if the sibling academy-ui resource keeps
// its shared admin role files, honor them (nickname -> "admin"). Absence of
// the files is fine; config serverAdmins/serverAdminGroups always work.
let ecosystemAdminCache = null;
/** Configured admin role words (`adminRoleKeywords`); defaults to the exact previously hardcoded list when unset. */
function configuredAdminWords() {
    try {
        const config = safeConfig();
        return (0, adminDiscovery_1.adminWordSetFromConfig)(config?.adminRoleKeywords);
    }
    catch (_) {
        return (0, adminDiscovery_1.adminWordSetFromConfig)(undefined);
    }
}
function ecosystemAdminNicknames() {
    try {
        const nowMs = Date.now();
        if (ecosystemAdminCache && nowMs - ecosystemAdminCache.at < 30000) {
            return ecosystemAdminCache.nicknames;
        }
        const nicknames = new Set();
        const base = (0, path_1.join)(__dirname, '..', '..', 'academy-ui', 'data');
        const mark = (nick) => nicknames.add(nick.trim().toLowerCase());
        try {
            const permsPath = (0, path_1.join)(base, 'permissions.json');
            if ((0, fs_1.existsSync)(permsPath)) {
                const perms = JSON.parse((0, fs_1.readFileSync)(permsPath, 'utf8'));
                const words = configuredAdminWords();
                for (const [nick, role] of Object.entries(perms || {})) {
                    if (words.has(String(role).trim().toLowerCase()))
                        mark(nick);
                }
            }
        }
        catch (_) { }
        try {
            const rolesPath = (0, path_1.join)(base, 'roles.json');
            if ((0, fs_1.existsSync)(rolesPath)) {
                const roles = JSON.parse((0, fs_1.readFileSync)(rolesPath, 'utf8'));
                const adminWords = configuredAdminWords();
                for (const [nick, entry] of Object.entries(roles || {})) {
                    const e = entry;
                    const candidates = [];
                    if (typeof e === 'string')
                        candidates.push(e);
                    if (e && typeof e === 'object') {
                        if (typeof e.legacy === 'string')
                            candidates.push(e.legacy);
                        if (Array.isArray(e.roles))
                            candidates.push(...e.roles.map((r) => String(r)));
                        if (typeof e.role === 'string')
                            candidates.push(e.role);
                    }
                    if (candidates.some(c => adminWords.has(c.trim().toLowerCase())))
                        mark(nick);
                }
            }
        }
        catch (_) { }
        ecosystemAdminCache = { at: nowMs, nicknames };
        return nicknames;
    }
    catch (_) {
        return new Set();
    }
}
function isServerAdminOrOwner(player) {
    try {
        let config = null;
        try {
            config = (0, config_1.getConfigManager)().getAll();
        }
        catch (_) { }
        if ((0, utils_1.isServerAdminOrOwner)(player, config))
            return true;
        const identifiers = (0, adminDiscovery_1.playerIdentifiers)(player);
        const nick = String(player.nickname || player.name || '').trim().toLowerCase();
        if (nick && ecosystemAdminNicknames().has(nick))
            return true;
        // Union with read-only discovered ecosystem admin/owner files (cached).
        // Empty discovery result = fail closed (no auto-admin).
        try {
            const discovered = discoveredAdminIdentifiers();
            if (discovered.size && identifiers.some(id => discovered.has(id)))
                return true;
        }
        catch (_) { }
        return false;
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] isServerAdminOrOwner failed:`, error);
        return false;
    }
}
let discoveredAdminCache = null;
function discoveredAdminIdentifiers() {
    try {
        const nowMs = Date.now();
        if (discoveredAdminCache && nowMs - discoveredAdminCache.at < 30000) {
            return discoveredAdminCache.identifiers;
        }
        const resourcesDir = (0, path_1.join)(__dirname, '..', '..');
        const { identifiers } = (0, adminDiscovery_1.discoverAdminIdentifiers)(resourcesDir, [...configuredAdminWords()]);
        discoveredAdminCache = { at: nowMs, identifiers };
        return identifiers;
    }
    catch (_) {
        return new Set();
    }
}
function checkPermission(player, permission) {
    if (isServerAdminOrOwner(player))
        return true;
    const perms = getPlayerPermissions(player);
    const required = Array.isArray(permission) ? permission : [permission];
    return required.every(p => perms.includes(p) || perms.includes('discipline.admin.*'));
}
Events.on('resourceStart', async (resourceName) => {
    console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] resourceStart event received: ${resourceName}`);
    if (resourceName !== constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME)
        return;
    console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Initializing...`);
    await initialize();
});
Events.on('resourceStop', (resourceName) => {
    if (resourceName !== constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME)
        return;
    (0, database_1.closeDatabase)();
    isInitialized = false;
    console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Stopped`);
});
function safeConfig() {
    try {
        return (0, config_1.getConfigManager)().getAll();
    }
    catch (_) {
        return null;
    }
}
function resolvedProvider() {
    return (0, characterProvider_1.resolveCharacterProvider)(safeConfig());
}
function setPlayerExpandos(player, character) {
    player.disciplineCharacterId = character.id;
    player.disciplineAccountId = character.accountId || undefined;
    player.disciplinePermissions = permissionService.getEffectivePermissions(character.id);
    player.disciplineRoles = characterService.getRoles(character.id).map(r => r.role);
    player.disciplineIsAdmin = (player.disciplineRoles || []).includes('administrator') || isServerAdminOrOwner(player);
}
/**
 * Additive-only external -> discipline role mapping (`roleMapping` +
 * `roleMappingAutoAssign`, default off). Runs on connect and external
 * provider changes; never removes roles and never consults
 * config.serverAdmins (the admin bypass, not a role grant).
 */
function applyRoleMapping(character, externalRoles, label, player) {
    try {
        const config = safeConfig();
        if (!config || config.roleMappingAutoAssign !== true)
            return;
        const mapping = config.roleMapping;
        if (!mapping || typeof mapping !== 'object' || Object.keys(mapping).length === 0)
            return;
        const results = characterService.applyExternalRoleMapping(character.id, externalRoles, mapping, (ext) => (0, locales_1.t)('role_auto_assign_reason', getLocale(), { external: ext }));
        const newly = results.filter(r => r.assigned);
        if (newly.length) {
            console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Role mapping applied for ${label}: ${newly.map(r => `${r.external} -> ${r.internal}`).join(', ')}`);
            if (player) {
                const fresh = characterService.findById(character.id);
                if (fresh)
                    setPlayerExpandos(player, fresh);
            }
        }
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Role mapping auto-assign failed:`, error);
    }
}
function applyRoleMappingForPlayer(player, character) {
    try {
        const resourcesDir = (0, path_1.join)(__dirname, '..', '..');
        applyRoleMapping(character, (0, externalRoles_1.externalRolesForPlayer)(player, resourcesDir), player.nickname, player);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Role mapping lookup failed:`, error);
    }
}
const fallbackLinkWarned = new Set();
function linkPlayerCharacter(player) {
    if (!isInitialized)
        return null;
    try {
        const identities = (0, characterProvider_1.collectPlayerIdentities)(player);
        const serverId = identities.serverId || identities.id || null;
        const accountId = identities.accountId || null;
        const resolved = resolvedProvider();
        // 1) External provider chain: first adapter that knows this player.
        for (const provider of resolved.providers) {
            let ext = null;
            try {
                ext = provider.resolveForPlayer(identities);
            }
            catch (_) {
                ext = null;
            }
            if (!ext)
                continue;
            const character = characterService.mirrorExternal(ext, {
                playerServerId: serverId,
                accountId,
                legacyNickname: identities.nickname || null
            });
            if (character) {
                setPlayerExpandos(player, character);
                return character;
            }
        }
        // 2) Existing linked row (standalone row, earlier fallback, or an
        //    already-mirrored external row) — reuse, never duplicate.
        const existing = (serverId ? characterService.findByServerId(serverId) : null) ||
            (accountId ? (characterService.findByAccountId(accountId)[0] ?? null) : null);
        if (existing) {
            setPlayerExpandos(player, existing);
            return existing;
        }
        // 3) Universal fallback: build/find a local row from the player's own
        //    identifiers. Linking must not fail (or retry-spam) just because
        //    an external provider is missing/incomplete; a later external
        //    mirror upgrades this row in place.
        const fallback = characterService.ensureFallbackCharacter({
            serverId,
            accountId,
            nickname: identities.nickname || identities.name || null,
            displayName: identities.displayName || identities.nickname || identities.name || null
        });
        if (fallback) {
            const warnKey = identities.nickname || serverId || 'player';
            if (resolved.mode === 'external' || resolved.mode === 'external-unavailable') {
                if (!fallbackLinkWarned.has(warnKey)) {
                    fallbackLinkWarned.add(warnKey);
                    console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] No external character found for ${warnKey}; linked fallback identity "${fallback.firstName} ${fallback.lastName}" (will upgrade when a provider matches)`);
                }
            }
            setPlayerExpandos(player, fallback);
            return fallback;
        }
        return null;
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] linkPlayerCharacter failed for ${player.nickname}:`, error);
        return null;
    }
}
/**
 * Re-mirror the player's external character (identity may have been edited
 * or the player may have switched alts since connecting) and return the
 * freshest discipline row. Falls back to the given character on any issue.
 */
function refreshCharacterFromProvider(player, character) {
    try {
        const identities = (0, characterProvider_1.collectPlayerIdentities)(player);
        const resolved = resolvedProvider();
        for (const provider of resolved.providers) {
            let ext = null;
            try {
                ext = provider.resolveForPlayer(identities);
            }
            catch (_) {
                ext = null;
            }
            if (!ext)
                continue;
            const fresh = characterService.mirrorExternal(ext, {
                playerServerId: identities.serverId || identities.id || null,
                accountId: identities.accountId || null,
                legacyNickname: identities.nickname || null
            });
            if (fresh)
                return fresh;
        }
        return character;
    }
    catch (_) {
        return character;
    }
}
// External provider lifecycle: academy-characters announces the account
// nickname when a character is created/entered/edited or an alt is switched.
// Re-mirror immediately so discipline identity (and the F7 badge) stay fresh.
function onExternalProviderEvent(nick) {
    try {
        if (!isInitialized)
            return;
        const resolved = resolvedProvider();
        const identities = { nickname: String(nick ?? '') };
        for (const provider of resolved.providers) {
            let ext = null;
            try {
                ext = provider.resolveForPlayer(identities);
            }
            catch (_) {
                ext = null;
            }
            if (ext) {
                const mirrored = characterService.mirrorExternal(ext, { legacyNickname: String(nick ?? '') || null });
                if (mirrored) {
                    const resourcesDir = (0, path_1.join)(__dirname, '..', '..');
                    applyRoleMapping(mirrored, (0, externalRoles_1.externalRolesForIdentifiers)(resourcesDir, [String(nick ?? '')]), String(nick ?? mirrored.id));
                }
            }
        }
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] External provider event handling failed:`, error);
    }
}
Events.on('academy:player:entered', onExternalProviderEvent);
Events.on('academy:character:created', onExternalProviderEvent);
Events.on('academy:character:edited', onExternalProviderEvent);
Events.on('academy:alt:switch', onExternalProviderEvent);
Events.on('academy:sorting:finalize', (nick, house) => {
    onExternalProviderEvent(nick);
    try {
        if (!isInitialized || typeof house !== 'string' || !house.trim())
            return;
        const row = characterService.findByExternalIdAny((0, characterProvider_1.sanitizeExternalId)(nick));
        if (row && row.house !== house.trim()) {
            characterService.update(row.id, { house: house.trim() });
        }
    }
    catch (_) { }
});
Events.on('playerConnected', (player) => {
    const character = linkPlayerCharacter(player);
    if (!character) {
        // Connected before initialization completed (or linking failed): retry.
        let attempts = 0;
        const retry = () => {
            attempts++;
            const linked = linkPlayerCharacter(player);
            if (linked) {
                applyRoleMappingForPlayer(player, linked);
                console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Player linked on retry: ${player.nickname}`);
                return;
            }
            if (attempts >= 15) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Could not link character for ${player.nickname} after retries`);
                return;
            }
            setTimeout(retry, 2000);
        };
        setTimeout(retry, 2000);
        return;
    }
    auditService.log({
        action: 'login',
        actorId: character.id,
        actorName: `${character.firstName} ${character.lastName}`,
        targetType: 'system',
        targetId: null,
        targetName: null,
        details: { serverId: player.serverId },
        ipAddress: null,
        userAgent: null
    });
    console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Player connected: ${player.nickname} (${character.firstName} ${character.lastName})`);
    // Additive-only external role mapping (no-op unless roleMappingAutoAssign
    // is enabled with a non-empty roleMapping in config).
    applyRoleMappingForPlayer(player, character);
});
Events.on('playerDisconnected', (player, reason) => {
    if (!isInitialized || !player.disciplineCharacterId)
        return;
    const character = characterService.findById(player.disciplineCharacterId);
    if (character) {
        auditService.log({
            action: 'logout',
            actorId: character.id,
            actorName: `${character.firstName} ${character.lastName}`,
            targetType: 'system',
            targetId: null,
            targetName: null,
            details: { reason },
            ipAddress: null,
            userAgent: null
        });
    }
    console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Player disconnected: ${player.nickname} (${reason})`);
});
Events.onClient('discipline:ui:action', (player, raw) => {
    const action = parsePayload(raw);
    if (!action || !action.requestId) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Malformed discipline:ui:action from ${player.nickname} (missing requestId)`);
        return;
    }
    if (!isInitialized) {
        emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('server_not_ready', getLocale())));
        return;
    }
    let character = getCharacterForPlayer(player);
    if (!character) {
        // Lazy link: player connected before init or linking retry did not run yet.
        character = linkPlayerCharacter(player);
    }
    if (!character) {
        emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('character_not_found', getLocale())));
        return;
    }
    // Percent-fresh identity: expandos are unreliable across ArcaneMP event
    // wrappers, and the external character may have changed since connect.
    character = refreshCharacterFromProvider(player, character);
    setPlayerExpandos(player, character);
    handleUIAction(player, character, action);
});
function handleUIAction(player, character, action) {
    switch (action.type) {
        case 'cases:list': {
            try {
                const filters = action.payload.filters || {};
                const page = action.payload.page || 1;
                const pageSize = action.payload.pageSize || 25;
                const result = caseService.list(filters, page, pageSize);
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(result));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:list failed:`, error);
                const msg = error instanceof Error ? error.message : (0, locales_1.t)('failed_list_cases', getLocale());
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.localizeMessage)(msg, getLocale())));
            }
            break;
        }
        case 'cases:statusCounts': {
            try {
                const counts = caseService.getStatusCounts();
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)({ status: counts, counts }));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:statusCounts failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: error instanceof Error ? error.message : (0, locales_1.t)('failed_list_cases', getLocale()) })));
            }
            break;
        }
        case 'cases:get': {
            try {
                const caseData = caseService.findById(action.payload.id);
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(caseData));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:get failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: error instanceof Error ? error.message : (0, locales_1.t)('failed_load_case', getLocale()) })));
            }
            break;
        }
        case 'cases:create': {
            if (!checkPermission(player, 'discipline.case.create')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                const newCase = caseService.create({
                    title: action.payload.title,
                    description: action.payload.description,
                    caseType: action.payload.caseType,
                    status: action.payload.status || 'open',
                    priority: action.payload.priority || 2,
                    reportedBy: character.id,
                    assignedTo: action.payload.assignedTo || null,
                    subjectCharacterId: action.payload.subjectCharacterId,
                    incidentDate: action.payload.incidentDate || (0, utils_1.now)(),
                    incidentLocation: action.payload.incidentLocation || null,
                    isConfidential: action.payload.isConfidential || false,
                    evidence: action.payload.evidence || [],
                    tags: []
                }, character.id, `${character.firstName} ${character.lastName}`);
                broadcastCaseEvent(newCase, 'created');
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(newCase, (0, locales_1.t)('case_created', getLocale())));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:create failed:`, error);
                const msg = error instanceof Error ? error.message : (0, locales_1.t)('failed_create_case', getLocale());
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)(/FOREIGN KEY|constraint/i.test(msg) ? (0, locales_1.t)('invalid_character_reference', getLocale()) : (0, locales_1.localizeMessage)(msg, getLocale())));
            }
            break;
        }
        case 'cases:update': {
            const existingCase = caseService.findById(action.payload.id);
            if (!existingCase) {
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('case_not_found', getLocale())));
                return;
            }
            const canUpdate = checkPermission(player, 'discipline.case.update') ||
                (checkPermission(player, 'discipline.case.update_own') && existingCase.reportedBy === character.id);
            if (!canUpdate) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            const updated = caseService.update(action.payload.id, action.payload.updates, character.id, `${character.firstName} ${character.lastName}`);
            if (updated)
                broadcastCaseEvent(updated, 'updated');
            emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(updated, (0, locales_1.t)('case_updated', getLocale())));
            break;
        }
        case 'cases:assign': {
            if (!checkPermission(player, 'discipline.case.assign')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                const previousAssignee = caseService.findById(action.payload.id)?.assignedTo || null;
                const updated = caseService.assign(action.payload.id, action.payload.assignedTo, character.id, `${character.firstName} ${character.lastName}`);
                if (updated) {
                    broadcastCaseEvent(updated, 'assigned', previousAssignee && previousAssignee !== action.payload.assignedTo ? [previousAssignee] : []);
                }
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(updated, (0, locales_1.t)('case_assigned', getLocale())));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:assign failed:`, error);
                const msg = error instanceof Error ? error.message : (0, locales_1.t)('failed_assign_case', getLocale());
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)(/FOREIGN KEY|constraint/i.test(msg) ? (0, locales_1.t)('invalid_assignee_reference', getLocale()) : (0, locales_1.localizeMessage)(msg, getLocale())));
            }
            break;
        }
        case 'cases:close': {
            if (!checkPermission(player, 'discipline.case.close')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            const updated = caseService.close(action.payload.id, character.id, action.payload.reason, character.id, `${character.firstName} ${character.lastName}`);
            emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(updated, (0, locales_1.t)('case_closed', getLocale())));
            break;
        }
        case 'witnesses:list': {
            try {
                const witnesses = witnessService.findByCase(action.payload.caseId);
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(witnesses));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] witnesses:list failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: error instanceof Error ? error.message : (0, locales_1.t)('failed_list_witnesses', getLocale()) })));
            }
            break;
        }
        case 'witnesses:submit': {
            if (!checkPermission(player, 'discipline.witness.submit')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                const witness = witnessService.submit({
                    caseId: action.payload.caseId,
                    witnessCharacterId: character.id,
                    statement: action.payload.statement,
                    status: action.payload.status || 'pending'
                }, character.id, `${character.firstName} ${character.lastName}`);
                const submittedCase = caseService.findById(witness.caseId);
                if (submittedCase)
                    broadcastCaseEvent(submittedCase, 'witness:added');
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(witness, (0, locales_1.t)('witness_submitted', getLocale())));
            }
            catch (error) {
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.localizeMessage)(error instanceof Error ? error.message : (0, locales_1.t)('failed_submit_witness', getLocale()), getLocale())));
            }
            break;
        }
        case 'characters:me': {
            try {
                const locale = getLocale();
                const serverAdmin = isServerAdminOrOwner(player);
                const roles = characterService.getRoles(character.id).map(r => r.role);
                const isAdmin = serverAdmin || roles.includes('administrator');
                const permissions = isAdmin
                    ? Object.values(constants_1.DISCIPLINE_CONSTANTS.PERMISSIONS)
                    : permissionService.getEffectivePermissions(character.id);
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)({
                    id: character.id,
                    firstName: character.firstName,
                    lastName: character.lastName,
                    house: character.house,
                    year: character.year,
                    characterProvider: character.characterProvider || null,
                    externalId: character.externalId || null,
                    version: constants_1.DISCIPLINE_CONSTANTS.VERSION,
                    isActive: character.isActive,
                    isAdmin,
                    isServerAdmin: serverAdmin,
                    roles,
                    permissions,
                    locale,
                    strings: locales_1.LOCALES[locale]
                }));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:me failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: error instanceof Error ? error.message : (0, locales_1.t)('failed_load_character', getLocale()) })));
            }
            break;
        }
        case 'characters:search': {
            if (!checkPermission(player, 'discipline.character.read')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                characterService.syncExternalCharacters(500);
            }
            catch (_) { }
            const results = action.payload.query ? characterService.search(action.payload.query) : characterService.list(true, 1, 50).data;
            emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(results));
            break;
        }
        case 'characters:dossier': {
            if (!checkPermission(player, 'discipline.character.read')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                const targetId = String(action.payload.id || '');
                const dossier = targetId ? characterService.getDossierStats(targetId) : null;
                if (!dossier) {
                    emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('character_not_found', getLocale())));
                    return;
                }
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(dossier));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:dossier failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: error instanceof Error ? error.message : (0, locales_1.t)('failed_load_character', getLocale()) })));
            }
            break;
        }
        case 'audit:list': {
            if (!checkPermission(player, 'discipline.admin.audit_read')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                const result = auditService.findAll(action.payload.filters || {}, action.payload.page || 1, action.payload.pageSize || 50);
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(result));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] audit:list failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: error instanceof Error ? error.message : (0, locales_1.t)('failed_load_audit', getLocale()) })));
            }
            break;
        }
        case 'audit:caseTimeline': {
            try {
                const caseId = String(action.payload.caseId || action.payload.id || '');
                const caseData = caseId ? caseService.findById(caseId) : null;
                if (!caseData) {
                    emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('case_not_found', getLocale())));
                    return;
                }
                const isParticipant = caseData.reportedBy === character.id ||
                    caseData.assignedTo === character.id ||
                    caseData.subjectCharacterId === character.id ||
                    witnessService.findByCase(caseId).some(w => w.witnessCharacterId === character.id);
                if (!isParticipant && !checkPermission(player, 'discipline.case.read')) {
                    emitResponse(player, action.requestId, permDenied());
                    return;
                }
                const timeline = auditService.getCaseTimeline(caseId);
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(timeline));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] audit:caseTimeline failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: error instanceof Error ? error.message : (0, locales_1.t)('failed_load_audit', getLocale()) })));
            }
            break;
        }
        case 'roles:list': {
            if (!checkPermission(player, 'discipline.permission.view')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(permissionService.listRoles()));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] roles:list failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: (0, locales_1.t)('failed_load_roles', getLocale()) })));
            }
            break;
        }
        case 'characters:roles:get': {
            if (!checkPermission(player, 'discipline.permission.view')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                const targetInput = action.payload.character ?? action.payload.characterId ?? action.payload.id ?? action.payload.query ?? '';
                const target = resolveRoleTarget(targetInput);
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(buildRoleOverview(player, target)));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:roles:get failed:`, error instanceof Error ? error.message : error);
                emitResponse(player, action.requestId, roleTargetError(error));
            }
            break;
        }
        case 'characters:roles:grant': {
            if (!checkPermission(player, 'discipline.permission.grant')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                const targetInput = action.payload.character ?? action.payload.characterId ?? action.payload.id ?? '';
                const result = grantRoleToTarget(player, character, targetInput, action.payload.role, action.payload.reason);
                if (!result.ok) {
                    emitResponse(player, action.requestId, result.response);
                    return;
                }
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)({ alreadyAssigned: result.alreadyAssigned, ...result.overview }, result.alreadyAssigned ? (0, locales_1.t)('role_already_assigned', getLocale()) : (0, locales_1.t)('role_assigned', getLocale())));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:roles:grant failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: (0, locales_1.t)('failed_grant_role', getLocale()) })));
            }
            break;
        }
        case 'characters:roles:revoke': {
            if (!checkPermission(player, 'discipline.permission.revoke')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            try {
                const targetInput = action.payload.character ?? action.payload.characterId ?? action.payload.id ?? '';
                const result = revokeRoleFromTarget(player, character, targetInput, action.payload.role, action.payload.reason);
                if (!result.ok) {
                    emitResponse(player, action.requestId, result.response);
                    return;
                }
                emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)({ wasAssigned: result.wasAssigned, ...result.overview }, result.wasAssigned ? (0, locales_1.t)('role_revoked', getLocale()) : (0, locales_1.t)('role_not_assigned', getLocale())));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:roles:revoke failed:`, error);
                emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('internal_error', getLocale(), { message: (0, locales_1.t)('failed_revoke_role', getLocale()) })));
            }
            break;
        }
        case 'permissions:grant': {
            if (!checkPermission(player, 'discipline.permission.grant')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            const grant = permissionService.grantPermission(action.payload.characterId, action.payload.permission, character.id, action.payload.expiresAt, action.payload.reason);
            emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(grant, (0, locales_1.t)('permission_granted', getLocale())));
            break;
        }
        case 'permissions:revoke': {
            if (!checkPermission(player, 'discipline.permission.revoke')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            const success = permissionService.revokePermission(action.payload.characterId, action.payload.permission);
            emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)({ success }, (0, locales_1.t)('permission_revoked', getLocale())));
            break;
        }
        case 'roles:assign': {
            if (!checkPermission(player, 'discipline.permission.grant')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            const assignment = permissionService.assignRole(action.payload.characterId, action.payload.role, character.id, action.payload.expiresAt, action.payload.reason);
            emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)(assignment, (0, locales_1.t)('role_assigned', getLocale())));
            break;
        }
        case 'roles:revoke': {
            if (!checkPermission(player, 'discipline.permission.revoke')) {
                emitResponse(player, action.requestId, permDenied());
                return;
            }
            const success = permissionService.revokeRole(action.payload.characterId, action.payload.role);
            emitResponse(player, action.requestId, (0, utils_1.createSuccessResponse)({ success }, (0, locales_1.t)('role_revoked', getLocale())));
            break;
        }
        default:
            emitResponse(player, action.requestId, (0, utils_1.createErrorResponse)((0, locales_1.t)('unknown_action', getLocale(), { action: action.type })));
    }
}
function parsePayload(raw) {
    if (raw && typeof raw === 'object')
        return raw;
    try {
        return JSON.parse(String(raw || '{}')) || {};
    }
    catch {
        return {};
    }
}
function emitResponse(player, requestId, response) {
    try {
        player.emit('discipline:ui:response', JSON.stringify({ requestId, response }));
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] emitResponse failed:`, error);
    }
}
function emitNotification(player, notification) {
    try {
        player.emit('discipline:notification', JSON.stringify(notification));
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] emitNotification failed:`, error);
    }
}
const CASE_BROADCAST_EVENTS = {
    created: 'discipline:case:created',
    updated: 'discipline:case:updated',
    assigned: 'discipline:case:assigned',
    'witness:added': 'discipline:witness:added'
};
function canReadCaseForBroadcast(player, characterId, participantSet) {
    if (checkPermission(player, 'discipline.case.read_all'))
        return true;
    if (!checkPermission(player, 'discipline.case.read'))
        return false;
    return participantSet.has(characterId);
}
function broadcastCaseEvent(caseRecord, eventType, extraParticipantIds = []) {
    try {
        const broadcastConfig = (0, config_1.getConfigManager)().getAll().broadcast;
        if (broadcastConfig && broadcastConfig.enabled === false)
            return;
        if (!caseRecord || !caseRecord.id)
            return;
        const witnessIds = witnessService.findByCase(caseRecord.id).map(w => w.witnessCharacterId);
        const participants = (0, utils_1.collectCaseParticipants)(caseRecord, witnessIds, extraParticipantIds);
        const participantSet = new Set(participants);
        const online = PlayerManager.getAll() || [];
        const wrappers = online.map(p => ({
            player: p,
            characterId: p.disciplineCharacterId || null
        }));
        const recipients = (0, utils_1.selectBroadcastRecipients)(wrappers, participants, w => w.characterId, w => w.characterId !== null && canReadCaseForBroadcast(w.player, w.characterId, participantSet));
        const eventName = CASE_BROADCAST_EVENTS[eventType];
        const payload = JSON.stringify({ caseId: caseRecord.id, eventType });
        recipients.forEach(({ player }) => {
            try {
                player.emit(eventName, payload);
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] broadcast ${eventName} to ${player.nickname} failed:`, error);
            }
        });
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] broadcastCaseEvent(${eventType}) failed:`, error);
    }
}
Events.on('chatCommand', (player, _message, command, args) => {
    if (command !== 'discipline')
        return;
    if (!isInitialized)
        return;
    const subcommand = args[0]?.toLowerCase();
    switch (subcommand) {
        case 'ui':
            try {
                player.emit('discipline:ui:toggle', JSON.stringify({ page: 'dashboard' }));
            }
            catch (error) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] ui open emit failed:`, error);
            }
            break;
        case 'cases':
            if (args[1] === 'list') {
                const result = caseService.list({}, 1, 10);
                let msg = `${(0, locales_1.t)('chat_cases_header', getLocale(), { total: result.total })}\n`;
                for (const c of result.data) {
                    msg += `#${c.caseNumber} - ${c.title} [${c.status}]${c.subjectName ? ` - ${c.subjectName}` : ''}\n`;
                }
                player.sendChat(msg);
            }
            break;
        case 'link': {
            const character = getCharacterForPlayer(player);
            if (!character) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] /discipline link failed for ${player.nickname}`);
                player.sendChat((0, locales_1.t)('chat_link_failed', getLocale()));
                break;
            }
            const roles = characterService.getRoles(character.id).map(r => r.role);
            const linkLocale = getLocale();
            player.sendChat((0, locales_1.t)('chat_linked', linkLocale, { name: `${character.firstName} ${character.lastName}`, id: character.id, roles: roles.join(', ') || (0, locales_1.t)('chat_no_roles', linkLocale) }));
            break;
        }
        case 'provision':
            if (args[1] === 'create') {
                if (!isServerAdminOrOwner(player) && !checkPermission(player, 'discipline.admin.provision')) {
                    player.sendChat((0, locales_1.t)('chat_provision_denied', getLocale()));
                    break;
                }
                try {
                    const provision = adminService.createProvisionSecret(24);
                    player.sendChat((0, locales_1.t)('chat_provision_created', getLocale(), { secret: provision.secret }));
                }
                catch (error) {
                    console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision create failed:`, error);
                    player.sendChat((0, locales_1.t)('chat_provision_create_failed', getLocale()));
                }
            }
            else if (args[1]) {
                const character = getCharacterForPlayer(player);
                if (!character) {
                    console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision redeem without linked character for ${player.nickname}`);
                    player.sendChat((0, locales_1.t)('chat_provision_no_character', getLocale()));
                    break;
                }
                try {
                    const result = adminService.provisionAdmin(args[1], character.id);
                    if (result.success) {
                        player.disciplineRoles = [...(player.disciplineRoles || []), 'administrator'];
                        player.disciplinePermissions = permissionService.getEffectivePermissions(character.id);
                        player.disciplineIsAdmin = true;
                    }
                    player.sendChat(result.success ? (0, locales_1.t)('administrator_role_granted', getLocale()) : (0, locales_1.t)('chat_provision_failed_with_error', getLocale(), { error: (0, locales_1.localizeMessage)(result.error || (0, locales_1.t)('provisioning_failed', getLocale()), getLocale()) }));
                }
                catch (error) {
                    console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision redeem failed:`, error);
                    player.sendChat((0, locales_1.t)('chat_provision_failed_with_error', getLocale(), { error: (0, locales_1.localizeMessage)(error instanceof Error ? error.message : (0, locales_1.t)('provisioning_failed', getLocale()), getLocale()) }));
                }
            }
            else {
                player.sendChat((0, locales_1.t)('chat_provision_usage', getLocale()));
            }
            break;
        case 'role': {
            const roleLocale = getLocale();
            const chatAction = String(args[1] || '').toLowerCase();
            const actor = getCharacterForPlayer(player);
            if (!actor) {
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] /discipline role ${chatAction} failed for ${player.nickname}: no linked character`);
                player.sendChat((0, locales_1.t)('chat_link_failed', roleLocale));
                break;
            }
            // Character may be a multi-word full name, so for add/remove the role
            // is located as the first known-role token after the sub-action:
            // tokens before it are the character, tokens after it are the reason.
            const parseRoleArgs = (tokens) => {
                if (tokens.length < 2)
                    return null;
                const known = new Set(knownRoleNames());
                const roleIndex = tokens.findIndex(tok => known.has(normalizeRoleName(tok)));
                if (roleIndex > 0) {
                    return {
                        characterRef: tokens.slice(0, roleIndex).join(' '),
                        role: normalizeRoleName(tokens[roleIndex]),
                        reason: tokens.slice(roleIndex + 1).join(' ') || undefined
                    };
                }
                if (roleIndex === 0)
                    return null;
                return {
                    characterRef: tokens.slice(0, -1).join(' '),
                    role: normalizeRoleName(tokens[tokens.length - 1]),
                    reason: undefined
                };
            };
            try {
                if (chatAction === 'list') {
                    if (!checkPermission(player, 'discipline.permission.view')) {
                        player.sendChat((0, locales_1.t)('insufficient_permissions', roleLocale));
                        break;
                    }
                    const characterRef = args.slice(2).join(' ');
                    if (!characterRef) {
                        player.sendChat((0, locales_1.t)('chat_role_usage', roleLocale));
                        break;
                    }
                    const target = resolveRoleTarget(characterRef);
                    const roles = characterService.getRoles(target.id).map(r => r.role);
                    player.sendChat((0, locales_1.t)('chat_role_list', roleLocale, {
                        name: `${target.firstName} ${target.lastName}`,
                        roles: roles.join(', ') || (0, locales_1.t)('chat_no_roles', roleLocale)
                    }));
                }
                else if (chatAction === 'add') {
                    if (!checkPermission(player, 'discipline.permission.grant')) {
                        player.sendChat((0, locales_1.t)('insufficient_permissions', roleLocale));
                        break;
                    }
                    const parsed = parseRoleArgs(args.slice(2));
                    if (!parsed) {
                        player.sendChat((0, locales_1.t)('chat_role_usage', roleLocale));
                        break;
                    }
                    const result = grantRoleToTarget(player, actor, parsed.characterRef, parsed.role, parsed.reason);
                    if (!result.ok) {
                        player.sendChat(result.response.error || (0, locales_1.t)('chat_role_failed', roleLocale));
                        break;
                    }
                    const c = result.overview.character;
                    player.sendChat((0, locales_1.t)(result.alreadyAssigned ? 'chat_role_already' : 'chat_role_added', roleLocale, { name: `${c.firstName} ${c.lastName}`, role: parsed.role }));
                }
                else if (chatAction === 'remove') {
                    if (!checkPermission(player, 'discipline.permission.revoke')) {
                        player.sendChat((0, locales_1.t)('insufficient_permissions', roleLocale));
                        break;
                    }
                    const parsed = parseRoleArgs(args.slice(2));
                    if (!parsed) {
                        player.sendChat((0, locales_1.t)('chat_role_usage', roleLocale));
                        break;
                    }
                    const result = revokeRoleFromTarget(player, actor, parsed.characterRef, parsed.role, parsed.reason);
                    if (!result.ok) {
                        player.sendChat(result.response.error || (0, locales_1.t)('chat_role_failed', roleLocale));
                        break;
                    }
                    const c = result.overview.character;
                    player.sendChat((0, locales_1.t)(result.wasAssigned ? 'chat_role_removed' : 'chat_role_not_assigned', roleLocale, { name: `${c.firstName} ${c.lastName}`, role: parsed.role }));
                }
                else {
                    player.sendChat((0, locales_1.t)('chat_role_usage', roleLocale));
                }
            }
            catch (error) {
                const msg = error instanceof Error ? error.message : '';
                console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] /discipline role ${chatAction} failed:`, error);
                if (/character not found/i.test(msg) || /character is required/i.test(msg)) {
                    player.sendChat((0, locales_1.t)('character_not_found', roleLocale));
                }
                else if (msg.startsWith('Multiple characters match')) {
                    player.sendChat((0, locales_1.localizeMessage)(msg, roleLocale));
                }
                else {
                    player.sendChat((0, locales_1.t)('chat_role_failed', roleLocale));
                }
            }
            break;
        }
        case 'help':
        default: {
            const helpLocale = getLocale();
            player.sendChat((0, locales_1.t)('chat_help_ui', helpLocale));
            player.sendChat((0, locales_1.t)('chat_help_cases', helpLocale));
            player.sendChat((0, locales_1.t)('chat_help_provision_create', helpLocale));
            player.sendChat((0, locales_1.t)('chat_help_provision', helpLocale));
            player.sendChat((0, locales_1.t)('chat_help_link', helpLocale));
            player.sendChat((0, locales_1.t)('chat_help_role_list', helpLocale));
            player.sendChat((0, locales_1.t)('chat_help_role_add', helpLocale));
            player.sendChat((0, locales_1.t)('chat_help_role_remove', helpLocale));
            break;
        }
    }
});
