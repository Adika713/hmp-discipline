"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminService = exports.PermissionService = exports.AuditService = exports.WitnessService = exports.CaseService = exports.CharacterService = void 0;
const repositories_1 = require("../database/repositories");
const caseRepositories_1 = require("../database/caseRepositories");
const config_1 = require("../config");
const database_1 = require("../database");
const utils_1 = require("../../shared/utils");
const constants_1 = require("../../shared/constants");
const characterProvider_1 = require("./characterProvider");
class CharacterService {
    characters;
    roles;
    characterRoles;
    characterPermissions;
    db;
    constructor(db) {
        this.db = db || (0, database_1.getDatabaseManager)();
        this.characters = new repositories_1.CharacterRepository(this.db);
        this.roles = new repositories_1.RoleRepository(this.db);
        this.characterRoles = new repositories_1.CharacterRoleRepository(this.db);
        this.characterPermissions = new repositories_1.CharacterPermissionRepository(this.db);
    }
    register(data) {
        const validation = (0, utils_1.validateCharacterInput)(data);
        if (!validation.valid) {
            throw new Error(`Invalid character data: ${validation.errors.join(', ')}`);
        }
        const existing = this.characters.findByServerId(data.serverId);
        if (existing) {
            throw new Error('Character with this server ID already exists');
        }
        const character = this.characters.create({
            ...data,
            createdBy: data.createdBy || null
        });
        this.assignDefaultRole(character.id);
        return character;
    }
    assignDefaultRole(characterId) {
        const studentRole = this.roles.findByName('student');
        if (studentRole) {
            this.characterRoles.assign(characterId, studentRole.id, characterId, undefined, 'Default role assignment');
        }
    }
    findById(id) {
        return this.characters.findById(id);
    }
    findByServerId(serverId) {
        return this.characters.findByServerId(serverId);
    }
    findByAccountId(accountId) {
        return this.characters.findByAccountId(accountId);
    }
    /**
     * Repeat-offender dossier aggregates for one character, derived from
     * cases where they are the subject. repeatOffender is true when
     * casesLast30Days >= REPEAT_OFFENDER_MIN_30D (3) OR totalCases >=
     * REPEAT_OFFENDER_MIN_TOTAL (5) — see DISCIPLINE_CONSTANTS.
     */
    getDossierStats(characterId) {
        const character = this.characters.findById(characterId);
        if (!character)
            return null;
        const cases = new caseRepositories_1.CaseRepository(this.db);
        const stats = cases.statsForSubject(characterId, constants_1.DISCIPLINE_CONSTANTS.REPEAT_OFFENDER_WINDOW_DAYS, constants_1.DISCIPLINE_CONSTANTS.DOSSIER_RECENT_CASES);
        const subjectName = `${character.firstName} ${character.lastName}`.trim();
        return {
            totalCases: stats.totalCases,
            openCases: stats.openCases,
            casesLast30Days: stats.casesLast30Days,
            lastCaseAt: stats.lastCaseAt,
            repeatOffender: stats.casesLast30Days >= constants_1.DISCIPLINE_CONSTANTS.REPEAT_OFFENDER_MIN_30D ||
                stats.totalCases >= constants_1.DISCIPLINE_CONSTANTS.REPEAT_OFFENDER_MIN_TOTAL,
            recentCases: stats.recent.map(c => ({ ...c, subjectName: subjectName || undefined }))
        };
    }
    findByExternal(provider, externalId) {
        return this.characters.findByExternal(provider, externalId);
    }
    findByExternalIdAny(externalId) {
        return this.characters.findByExternalIdAny(externalId);
    }
    findLegacyPlaceholder(firstName) {
        return this.characters.findLegacyPlaceholder(firstName);
    }
    lastExternalSyncAt = 0;
    mirrorWarnedKeys = new Set();
    warnMirrorOnce(key, error) {
        if (this.mirrorWarnedKeys.has(key))
            return;
        this.mirrorWarnedKeys.add(key);
        console.warn(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] mirrorExternal issue for ${key} (further occurrences suppressed):`, error instanceof Error ? error.message : error);
    }
    /**
     * Mirror an external provider character into the discipline characters
     * table as an idempotent upsert across ALL identity keys. Existing rows
     * are located by (provider, external_id), then player server id, then
     * account id, then legacy placeholder name. When several split rows
     * exist for the same person (e.g. a legacy server-linked "Student" row
     * plus a provider-mirrored row created at boot), they are consolidated
     * into the player-linked row — FK references, roles, and grants move
     * over, preserving the surviving id and its history — so unique
     * constraints can never fire from repeated mirroring.
     */
    mirrorExternal(ext, opts) {
        const warnKey = `${ext.provider}:${ext.externalId}`;
        try {
            const byExternal = this.characters.findByExternal(ext.provider, ext.externalId);
            const byServer = opts?.playerServerId ? this.characters.findByServerId(opts.playerServerId) : null;
            let byAccount = null;
            if (opts?.accountId) {
                const rows = this.characters.findByAccountId(opts.accountId);
                byAccount = rows.find(r => r.id !== byExternal?.id && r.id !== byServer?.id) || null;
            }
            let byLegacy = null;
            if (!byExternal && !byServer && !byAccount && opts?.legacyNickname) {
                byLegacy = this.characters.findLegacyPlaceholder(opts.legacyNickname);
            }
            const candidates = [];
            for (const row of [byServer, byExternal, byAccount, byLegacy]) {
                if (row && !candidates.some(c => c.id === row.id))
                    candidates.push(row);
            }
            // Keeper: the player-linked row wins (stable discipline id), then the
            // exact external row, then account/legacy matches.
            const keeper = byServer || byExternal || byAccount || byLegacy || null;
            if (keeper) {
                for (const other of candidates) {
                    if (other.id !== keeper.id) {
                        try {
                            this.characters.mergeCharacters(keeper.id, other.id);
                        }
                        catch (e) {
                            this.warnMirrorOnce(warnKey, e);
                        }
                    }
                }
                const refreshed = this.refreshFromExternal(keeper, ext, opts);
                return refreshed || this.characters.findById(keeper.id) || keeper;
            }
            let serverId = `ext:${ext.provider}:${ext.externalId}`;
            if (opts?.playerServerId && !this.characters.findByServerId(opts.playerServerId)) {
                serverId = opts.playerServerId;
            }
            try {
                return this.register({
                    serverId,
                    accountId: opts?.accountId ?? null,
                    characterProvider: ext.provider,
                    externalId: ext.externalId,
                    firstName: ext.firstName,
                    lastName: ext.lastName,
                    house: ext.house,
                    year: ext.year,
                    bloodStatus: null,
                    wandWood: null,
                    wandCore: null,
                    wandLength: null,
                    patronus: null,
                    bio: null,
                    avatarUrl: null,
                    isActive: true
                });
            }
            catch (insertError) {
                // Uniqueness race: re-resolve by any key and update/merge that row instead.
                const again = this.characters.findByExternal(ext.provider, ext.externalId) ||
                    (opts?.playerServerId ? this.characters.findByServerId(opts.playerServerId) : null) ||
                    (opts?.accountId ? (this.characters.findByAccountId(opts.accountId)[0] ?? null) : null);
                if (again) {
                    const refreshed = this.refreshFromExternal(again, ext, opts);
                    return refreshed || again;
                }
                this.warnMirrorOnce(warnKey, insertError);
                return null;
            }
        }
        catch (error) {
            this.warnMirrorOnce(warnKey, error);
            // Never lose the person entirely: return whichever row already exists.
            try {
                return this.characters.findByExternal(ext.provider, ext.externalId) ||
                    (opts?.playerServerId ? this.characters.findByServerId(opts.playerServerId) : null);
            }
            catch (_) {
                return null;
            }
        }
    }
    refreshFromExternal(row, ext, opts) {
        const updates = {
            firstName: ext.firstName,
            lastName: ext.lastName,
            characterProvider: ext.provider,
            externalId: ext.externalId
        };
        if (ext.house !== null)
            updates.house = ext.house;
        if (ext.year !== null)
            updates.year = ext.year;
        if (opts?.playerServerId && row.serverId !== opts.playerServerId &&
            !this.characters.findByServerId(opts.playerServerId)) {
            updates.serverId = opts.playerServerId;
        }
        if (opts?.accountId && !row.accountId)
            updates.accountId = opts.accountId;
        const changed = Object.keys(updates).some(key => row[key] !== updates[key]);
        if (!changed)
            return row;
        try {
            return this.characters.update(row.id, updates);
        }
        catch (error) {
            // e.g. a split row still holds the external identity: keep the valid
            // row; the next mirror pass consolidates before refreshing.
            this.warnMirrorOnce(`${ext.provider}:${ext.externalId}`, error);
            return this.characters.findById(row.id) || row;
        }
    }
    /**
     * Universal fallback when no external provider resolves a character:
     * find-or-create a local discipline row from the player's own
     * identifiers (server id / account id / nickname / display name).
     * Idempotent and never throws on uniqueness races — linking must always
     * be able to produce a valid row once the resource is initialized.
     * A later external mirror upgrades this row in place.
     */
    ensureFallbackCharacter(opts) {
        try {
            if (opts.serverId) {
                const byServer = this.characters.findByServerId(opts.serverId);
                if (byServer)
                    return byServer;
            }
            if (opts.accountId) {
                const byAccount = this.characters.findByAccountId(opts.accountId)[0];
                if (byAccount)
                    return byAccount;
            }
            const nickname = (opts.nickname || '').trim();
            const display = (opts.displayName || nickname || 'Unknown').trim() || 'Unknown';
            const parts = display.split(/\s+/).filter(Boolean);
            const firstName = parts[0] || 'Unknown';
            const lastName = parts.slice(1).join(' ') || 'Student';
            if (nickname) {
                const legacy = this.characters.findLegacyPlaceholder(nickname);
                if (legacy)
                    return legacy;
            }
            // Same person arriving with a different server id: match the row a
            // previous fallback created from the same display/nickname name.
            const byName = this.characters.findLegacyPlaceholder(firstName);
            if (byName && (byName.lastName === lastName || byName.lastName === 'Student' || !nickname)) {
                return byName;
            }
            const serverId = opts.serverId ||
                `ext:fallback:${(0, characterProvider_1.sanitizeExternalId)(nickname) || (0, utils_1.generateId)()}`;
            try {
                return this.register({
                    serverId,
                    accountId: opts.accountId ?? null,
                    characterProvider: null,
                    externalId: null,
                    firstName,
                    lastName,
                    house: null,
                    year: null,
                    bloodStatus: null,
                    wandWood: null,
                    wandCore: null,
                    wandLength: null,
                    patronus: null,
                    bio: null,
                    avatarUrl: null,
                    isActive: true
                });
            }
            catch (_) {
                return (opts.serverId ? this.characters.findByServerId(opts.serverId) : null) ||
                    (opts.accountId ? (this.characters.findByAccountId(opts.accountId)[0] ?? null) : null) ||
                    (nickname ? this.characters.findLegacyPlaceholder(nickname) : null);
            }
        }
        catch (error) {
            console.warn(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] ensureFallbackCharacter failed:`, error instanceof Error ? error.message : error);
            return null;
        }
    }
    /** Mirror every character the active external provider chain exposes. Returns how many were mirrored. */
    syncExternalCharacters(limit = 500, force = false) {
        if (!force && this.lastExternalSyncAt && Date.now() - this.lastExternalSyncAt < 10000)
            return 0;
        const providers = (0, characterProvider_1.getProviderChain)();
        if (!providers.length)
            return 0;
        let mirrored = 0;
        const seen = new Set();
        for (const provider of providers) {
            for (const ext of provider.listAll(limit)) {
                const key = `${ext.provider}:${ext.externalId}`;
                if (seen.has(key))
                    continue;
                seen.add(key);
                if (this.mirrorExternal(ext))
                    mirrored++;
            }
        }
        this.lastExternalSyncAt = Date.now();
        return mirrored;
    }
    getProfile(characterId) {
        const character = this.characters.findById(characterId);
        if (!character)
            return null;
        const roleAssignments = this.characterRoles.findByCharacter(characterId);
        const roleNames = roleAssignments.map(r => r.role);
        const permissions = this.getEffectivePermissions(characterId);
        return {
            ...character,
            roles: roleNames,
            permissions,
            caseCount: 0,
            witnessCount: 0
        };
    }
    search(query, limit = 50) {
        // Mirror provider characters matching the query first so people whose
        // discipline row does not exist yet are still findable by name.
        try {
            const providers = (0, characterProvider_1.getProviderChain)();
            const wanted = query.trim().toLowerCase();
            if (providers.length && wanted) {
                for (const provider of providers) {
                    for (const ext of provider.listAll(500)) {
                        const full = `${ext.firstName} ${ext.lastName}`.trim().toLowerCase();
                        if (full.includes(wanted) || ext.firstName.toLowerCase().includes(wanted) ||
                            ext.lastName.toLowerCase().includes(wanted) || ext.externalId.toLowerCase().includes(wanted)) {
                            this.mirrorExternal(ext);
                        }
                    }
                }
            }
        }
        catch (_) { }
        return this.characters.search(query, limit);
    }
    list(activeOnly = true, page = 1, pageSize = 25) {
        const safePage = Math.max(1, parseInt(String(page), 10) || 1);
        const safePageSize = Math.max(1, parseInt(String(pageSize), 10) || 25);
        const total = this.characters.getCount(activeOnly);
        return {
            data: this.characters.findAll(activeOnly, safePageSize, (safePage - 1) * safePageSize),
            total,
            page: safePage,
            pageSize: safePageSize,
            totalPages: Math.ceil(total / safePageSize)
        };
    }
    update(characterId, updates) {
        return this.characters.update(characterId, updates);
    }
    delete(characterId) {
        return this.characters.delete(characterId);
    }
    setActive(characterId, active) {
        return this.characters.setActive(characterId, active);
    }
    assignRole(characterId, roleName, assignedBy, expiresAt, reason) {
        const role = this.roles.findByName(roleName);
        if (!role) {
            throw new Error(`Role '${roleName}' not found`);
        }
        const character = this.characters.findById(characterId);
        if (!character) {
            throw new Error('Character not found');
        }
        // Idempotent: character_roles has no unique (character_id, role_id)
        // constraint, so re-granting a held role returns the existing row
        // instead of inserting a duplicate assignment.
        const existing = this.characterRoles.findByCharacter(characterId)
            .find(a => a.role === roleName);
        if (existing)
            return existing;
        return this.characterRoles.assign(characterId, role.id, assignedBy, expiresAt, reason);
    }
    revokeRole(characterId, roleName) {
        const role = this.roles.findByName(roleName);
        if (!role)
            return false;
        return this.characterRoles.revoke(characterId, role.id);
    }
    getRoles(characterId) {
        return this.characterRoles.findByCharacter(characterId);
    }
    hasRole(characterId, roleName) {
        const role = this.roles.findByName(roleName);
        if (!role)
            return false;
        return this.characterRoles.hasRole(characterId, role.id);
    }
    grantPermission(characterId, permissionName, grantedBy, expiresAt, reason) {
        const db = this.db.getConnection();
        const permRow = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permissionName);
        if (!permRow) {
            throw new Error(`Permission '${permissionName}' not found`);
        }
        const character = this.characters.findById(characterId);
        if (!character) {
            throw new Error('Character not found');
        }
        return this.characterPermissions.grant(characterId, permRow.id, grantedBy, expiresAt, reason);
    }
    revokePermission(characterId, permissionName) {
        const db = this.db.getConnection();
        const permRow = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permissionName);
        if (!permRow)
            return false;
        return this.characterPermissions.revoke(characterId, permRow.id);
    }
    getPermissions(characterId) {
        return this.characterPermissions.findByCharacter(characterId);
    }
    getEffectivePermissions(characterId) {
        const roleAssignments = this.characterRoles.findByCharacter(characterId);
        const roles = roleAssignments.map(r => r.role);
        // Built-in role permissions come from ROLE_PERMISSIONS constants;
        // config-defined custom roles only exist as DB rows, so union in the
        // DB role_permissions for every assigned role as well.
        const effective = new Set((0, utils_1.combinePermissions)(roles));
        for (const roleName of roles) {
            const row = this.roles.findByName(roleName);
            if (row) {
                for (const p of this.roles.getPermissions(row.id))
                    effective.add(p.name);
            }
        }
        const rolePermissions = Array.from(effective);
        const directPermissions = this.characterPermissions.findByCharacter(characterId).map(p => p.permission);
        const allPermissions = new Set([...rolePermissions, ...directPermissions]);
        return Array.from(allPermissions);
    }
    hasPermission(characterId, permission) {
        const permissions = this.getEffectivePermissions(characterId);
        return (0, utils_1.hasPermission)(permissions, permission);
    }
    getAllRoles() {
        return this.roles.findAll().map(r => r.name);
    }
    getRolePermissions(roleName) {
        const role = this.roles.findByName(roleName);
        if (!role)
            return [];
        return this.roles.getPermissions(role.id).map(p => p.name);
    }
    getAllRoleInfos() {
        return this.roles.findAll();
    }
    getRoleCatalog() {
        const customLabels = new Map();
        try {
            const cfg = (0, config_1.getConfigManager)(this.db).getAll();
            for (const r of (0, utils_1.normalizeCustomRoles)(cfg?.customRoles).roles) {
                customLabels.set(r.id, r.labels || {});
            }
        }
        catch (_) { }
        const builtins = new Set(utils_1.BUILT_IN_ROLE_IDS);
        return this.roles.findAll().map(r => ({
            name: r.name,
            displayName: r.displayName,
            description: r.description,
            hierarchyLevel: r.hierarchyLevel,
            permissions: this.roles.getPermissions(r.id).map(p => p.name),
            labels: customLabels.get(r.name),
            isCustom: !builtins.has(r.name)
        }));
    }
    /**
     * Seed config-defined custom roles (`customRoles`) into the roles table:
     * built-ins cannot be redefined (rejected with a warning), permission
     * strings must exist in the seeded permissions table (unknown strings
     * are skipped with a warning), and each role's permission links are
     * replaced from config on every startup so config stays authoritative.
     * Rows for roles later removed from config are left in place (existing
     * assignments keep working); see knownRoleNames() in main.ts.
     */
    seedCustomRoles(rawCustomRoles) {
        const seeded = [];
        const { roles, warnings } = (0, utils_1.normalizeCustomRoles)(rawCustomRoles);
        if (roles.length === 0)
            return { seeded, warnings };
        let permIdByName = new Map();
        try {
            const rows = this.db.getConnection().prepare('SELECT id, name FROM permissions').all();
            permIdByName = new Map(rows.map(r => [String(r.name), String(r.id)]));
        }
        catch (_) { }
        roles.forEach((entry, index) => {
            const validPermIds = [];
            for (const perm of entry.permissions) {
                const pid = permIdByName.get(perm);
                if (pid)
                    validPermIds.push(pid);
                else
                    warnings.push(`customRoles '${entry.id}': unknown permission '${perm}' skipped (not a seeded permission)`);
            }
            try {
                const row = this.roles.upsertCustomRole({
                    id: `role_${entry.id}`,
                    name: entry.id,
                    displayName: (entry.labels && (entry.labels.en || entry.labels.hu)) || entry.id,
                    description: entry.description ?? null,
                    hierarchyLevel: typeof entry.hierarchyLevel === 'number' ? entry.hierarchyLevel : 6 + index
                });
                if (!row) {
                    warnings.push(`customRoles '${entry.id}': could not create role row`);
                    return;
                }
                this.roles.setPermissions(row.id, validPermIds);
                seeded.push(entry.id);
            }
            catch (error) {
                warnings.push(`customRoles '${entry.id}': seeding failed (${error instanceof Error ? error.message : 'unknown error'})`);
            }
        });
        return { seeded, warnings };
    }
    countRoleHolders(roleName) {
        const role = this.roles.findByName(roleName);
        if (!role)
            return 0;
        return this.characterRoles.findByRole(role.id).length;
    }
    /**
     * Additive-only auto-assignment from external roles via `roleMapping`:
     * for each external role that maps to an existing discipline role
     * (built-in or custom DB role) the character does not hold yet, assign
     * it. Never removes or downgrades roles; manual grants are untouched.
     * Returns one entry per resolved mapping (`assigned` = newly granted).
     */
    applyExternalRoleMapping(characterId, externalRoles, mapping, makeReason) {
        const results = [];
        const character = this.characters.findById(characterId);
        if (!character)
            return results;
        for (const { external, internal } of (0, utils_1.resolveExternalRoleMapping)(externalRoles, mapping)) {
            const roleRow = this.roles.findByName(internal);
            if (!roleRow) {
                results.push({ external, internal, assigned: false });
                continue;
            }
            if (this.hasRole(characterId, internal)) {
                results.push({ external, internal, assigned: false });
                continue;
            }
            const reason = makeReason ? makeReason(external) : `Auto-assigned from external role mapping: ${external}`;
            this.assignRole(characterId, internal, characterId, undefined, reason);
            results.push({ external, internal, assigned: true });
        }
        return results;
    }
}
exports.CharacterService = CharacterService;
class CaseService {
    cases;
    characters;
    audit;
    config;
    db;
    constructor(db) {
        this.db = db || (0, database_1.getDatabaseManager)();
        this.cases = new caseRepositories_1.CaseRepository(this.db);
        this.characters = new repositories_1.CharacterRepository(this.db);
        this.audit = new caseRepositories_1.AuditRepository(this.db);
        this.config = (0, config_1.getConfigManager)(this.db);
    }
    characterName(id) {
        if (!id)
            return null;
        const c = this.characters.findById(id);
        if (!c)
            return null;
        const name = `${c.firstName} ${c.lastName}`.trim();
        return name || null;
    }
    enrichCase(caseRecord) {
        if (!caseRecord)
            return null;
        return {
            ...caseRecord,
            subjectName: this.characterName(caseRecord.subjectCharacterId) || undefined,
            reporterName: this.characterName(caseRecord.reportedBy) || undefined,
            assigneeName: this.characterName(caseRecord.assignedTo),
            closedByName: this.characterName(caseRecord.closedBy)
        };
    }
    ambiguousNameError(candidates) {
        const names = candidates.slice(0, 5).map(c => `${c.firstName} ${c.lastName}`.trim()).join(', ');
        return new Error(`Multiple characters match that name: ${names} - use the full name or character ID`);
    }
    // Resolves a subject/assignee reference given as character ID or name.
    // Tiers: exact ID, exact full name (first last or last first, case-insensitive),
    // exact unique first/last name, unique partial name. Throws clean errors.
    resolveCharacterReference(input, kind) {
        const label = kind === 'subject' ? 'Subject' : 'Assignee';
        const raw = String(input ?? '').trim();
        if (!raw) {
            throw new Error(kind === 'subject' ? 'Subject character is required' : 'Assignee character not found');
        }
        const byId = this.characters.findById(raw);
        if (byId)
            return byId;
        // External identity: a mirrored row can also be referenced by its
        // provider-side id (sanitized account nickname).
        const byExternalRow = this.characters.findByExternalIdAny(raw) ||
            this.characters.findByExternalIdAny((0, characterProvider_1.sanitizeExternalId)(raw));
        if (byExternalRow && (byExternalRow.externalId === raw ||
            byExternalRow.externalId === (0, characterProvider_1.sanitizeExternalId)(raw))) {
            return byExternalRow;
        }
        const wanted = raw.toLowerCase();
        const fullName = (c) => `${c.firstName} ${c.lastName}`.trim().toLowerCase();
        const swappedName = (c) => `${c.lastName} ${c.firstName}`.trim().toLowerCase();
        const byCharId = new Map();
        const collect = (list) => { for (const c of list)
            byCharId.set(c.id, c); };
        collect(this.characters.search(raw, 50));
        if (raw.includes(' ')) {
            // Full names span first/last columns, so single-column LIKE misses;
            // also search each token and match in JS below.
            for (const token of raw.split(/\s+/).filter(Boolean)) {
                collect(this.characters.search(token, 50));
            }
        }
        const results = Array.from(byCharId.values());
        const exact = results.filter(c => fullName(c) === wanted || swappedName(c) === wanted ||
            c.firstName.toLowerCase() === wanted || c.lastName.toLowerCase() === wanted);
        if (exact.length === 1)
            return exact[0];
        if (exact.length > 1) {
            const fullExact = exact.filter(c => fullName(c) === wanted || swappedName(c) === wanted);
            if (fullExact.length === 1)
                return fullExact[0];
            throw this.ambiguousNameError(exact);
        }
        const partial = results.filter(c => fullName(c).includes(wanted) || swappedName(c).includes(wanted) ||
            c.firstName.toLowerCase().includes(wanted) || c.lastName.toLowerCase().includes(wanted));
        if (partial.length === 1)
            return partial[0];
        if (partial.length > 1)
            throw this.ambiguousNameError(partial);
        // External provider tier: the person may exist only in a character
        // provider (never linked/mirrored yet). Mirror the match and use its
        // discipline row; never insert raw provider text into FK columns.
        const providers = (0, characterProvider_1.getProviderChain)();
        if (providers.length) {
            const mirror = (ext) => {
                const mirrored = new CharacterService(this.db).mirrorExternal(ext);
                if (!mirrored)
                    throw new Error(`${label} character not found`);
                return mirrored;
            };
            for (const provider of providers) {
                const byExternalId = provider.resolveByExternalId(raw);
                if (byExternalId)
                    return mirror(byExternalId);
            }
            const seenExt = new Set();
            const all = [];
            for (const provider of providers) {
                for (const ext of provider.listAll(500)) {
                    const key = `${ext.provider}:${ext.externalId}`;
                    if (seenExt.has(key))
                        continue;
                    seenExt.add(key);
                    all.push(ext);
                }
            }
            const extFull = (e) => `${e.firstName} ${e.lastName}`.trim().toLowerCase();
            const extSwapped = (e) => `${e.lastName} ${e.firstName}`.trim().toLowerCase();
            const asCharacter = (e) => ({ firstName: e.firstName, lastName: e.lastName });
            const exactExt = all.filter(e => extFull(e) === wanted || extSwapped(e) === wanted ||
                e.firstName.toLowerCase() === wanted || e.lastName.toLowerCase() === wanted);
            if (exactExt.length === 1)
                return mirror(exactExt[0]);
            if (exactExt.length > 1) {
                const fullExactExt = exactExt.filter(e => extFull(e) === wanted || extSwapped(e) === wanted);
                if (fullExactExt.length === 1)
                    return mirror(fullExactExt[0]);
                throw this.ambiguousNameError(exactExt.map(asCharacter));
            }
            const partialExt = all.filter(e => extFull(e).includes(wanted) || extSwapped(e).includes(wanted) ||
                e.firstName.toLowerCase().includes(wanted) || e.lastName.toLowerCase().includes(wanted));
            if (partialExt.length === 1)
                return mirror(partialExt[0]);
            if (partialExt.length > 1)
                throw this.ambiguousNameError(partialExt.map(asCharacter));
        }
        throw new Error(`${label} character not found`);
    }
    // Public entry point for role management: resolve a role target given as
    // character ID or name using the same tiers/ambiguity rules as subject
    // resolution. Never returns raw provider text as a discipline id.
    resolveCharacterReferenceForRoles(input) {
        return this.resolveCharacterReference(input, 'subject');
    }
    create(data, actorId, actorName) {
        if (!data.reportedBy || !this.characters.findById(data.reportedBy)) {
            throw new Error('Reporter character not found');
        }
        const subject = this.resolveCharacterReference(data.subjectCharacterId, 'subject');
        const assignee = data.assignedTo ? this.resolveCharacterReference(data.assignedTo, 'assignee') : null;
        const caseData = this.cases.create({
            ...data,
            subjectCharacterId: subject.id,
            assignedTo: assignee ? assignee.id : null
        });
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'case_created',
            actorId,
            actorName,
            targetType: 'case',
            targetId: caseData.id,
            targetName: caseData.caseNumber,
            details: { title: caseData.title, caseType: caseData.caseType, priority: caseData.priority, subjectCharacterId: caseData.subjectCharacterId }
        });
        return this.enrichCase(caseData);
    }
    findById(id) {
        return this.enrichCase(this.cases.findById(id));
    }
    findByCaseNumber(caseNumber) {
        return this.enrichCase(this.cases.findByCaseNumber(caseNumber));
    }
    /**
     * Case list with optional filters/sort (backward compatible — no
     * parameters means the original behaviour). Name-based participant
     * filters (subject/reporter/assignedTo as id or name) reuse
     * resolveCharacterReference: ambiguous names throw a clean error,
     * unknown names/endpoints simply match nothing (empty page).
     */
    list(filters = {}, page = 1, pageSize = 25) {
        const safePage = Math.max(1, parseInt(String(page), 10) || 1);
        const safePageSize = Math.max(1, parseInt(String(pageSize), 10) || 25);
        const f = { ...filters };
        const resolveNameFilter = (value, kind) => {
            if (!value || !String(value).trim())
                return null;
            try {
                return this.resolveCharacterReference(String(value), kind).id;
            }
            catch (error) {
                if (error instanceof Error && /Multiple characters match/.test(error.message))
                    throw error;
                return '__none__';
            }
        };
        const applyNameFilter = (resolved, apply) => {
            if (resolved === null)
                return false;
            if (resolved === '__none__') {
                f.status = '__none__';
                return true;
            }
            apply(resolved);
            return false;
        };
        try {
            if (applyNameFilter(resolveNameFilter(f.subject, 'subject'), id => { f.subjectCharacterId = id; })) { /* empty */ }
            else if (f.subject)
                delete f.subject;
            if (f.status !== '__none__' && applyNameFilter(resolveNameFilter(f.reporter, 'subject'), id => { f.reportedBy = id; })) { /* empty */ }
            else if (f.reporter)
                delete f.reporter;
            if (f.status !== '__none__' && f.assignedTo && applyNameFilter(resolveNameFilter(f.assignedTo, 'assignee'), id => { f.assignedTo = id; })) { /* empty */ }
        }
        catch (error) {
            throw error;
        }
        if (f.dateFrom) {
            const ms = Date.parse(String(f.dateFrom));
            if (Number.isFinite(ms))
                f.fromDate = ms;
            delete f.dateFrom;
        }
        if (f.dateTo) {
            const raw = String(f.dateTo);
            const ms = Date.parse(raw);
            if (Number.isFinite(ms))
                f.toDate = ms + (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? 86399999 : 0);
            delete f.dateTo;
        }
        if (f.severity !== undefined) {
            const sev = parseInt(String(f.severity), 10);
            if (Number.isInteger(sev) && sev >= 1 && sev <= 5)
                f.severity = sev;
            else
                delete f.severity;
        }
        if (f.status && f.status !== '__none__' &&
            !Object.values(constants_1.DISCIPLINE_CONSTANTS.CASE_STATUS).includes(f.status)) {
            delete f.status;
        }
        const validSorts = ['createdAt_desc', 'createdAt_asc', 'updatedAt_desc', 'severity_desc', 'status'];
        if (f.sort && !validSorts.includes(String(f.sort)))
            delete f.sort;
        const q = typeof f.q === 'string' ? f.q.trim() : '';
        if (q) {
            f.search = q;
            try {
                // Search the full string and each token (single-column LIKE cannot
                // match "First Last"), then union the participant ids.
                const svc = new CharacterService(this.db);
                const idSet = new Set();
                const terms = [q, ...q.split(/\s+/).filter(Boolean)];
                for (const term of terms) {
                    for (const c of svc.search(term, 100))
                        idSet.add(c.id);
                }
                const ids = Array.from(idSet);
                if (ids.length)
                    f.participantIds = ids;
            }
            catch (_) { }
        }
        const result = this.cases.findAll(f, safePage, safePageSize);
        return { ...result, data: result.data.map(c => this.enrichCase(c)) };
    }
    getStatusCounts() {
        return this.cases.countByStatus();
    }
    update(id, updates, actorId, actorName) {
        const existing = this.cases.findById(id);
        if (!existing)
            return null;
        const resolvedUpdates = { ...updates };
        if (resolvedUpdates.subjectCharacterId !== undefined) {
            resolvedUpdates.subjectCharacterId = this.resolveCharacterReference(resolvedUpdates.subjectCharacterId, 'subject').id;
        }
        if (resolvedUpdates.assignedTo) {
            resolvedUpdates.assignedTo = this.resolveCharacterReference(resolvedUpdates.assignedTo, 'assignee').id;
        }
        const updated = this.cases.update(id, resolvedUpdates);
        if (!updated)
            return null;
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'case_updated',
            actorId,
            actorName,
            targetType: 'case',
            targetId: id,
            targetName: existing.caseNumber,
            details: { changes: updates }
        });
        return this.enrichCase(updated);
    }
    assign(id, assignedTo, actorId, actorName) {
        const existing = this.cases.findById(id);
        if (!existing)
            return null;
        const resolvedAssignee = assignedTo
            ? this.resolveCharacterReference(assignedTo, 'assignee').id
            : null;
        const updated = this.cases.assign(id, resolvedAssignee);
        if (!updated)
            return null;
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'case_assigned',
            actorId,
            actorName,
            targetType: 'case',
            targetId: id,
            targetName: existing.caseNumber,
            details: { assignedTo: resolvedAssignee }
        });
        return this.enrichCase(updated);
    }
    close(id, closedBy, reason, actorId, actorName) {
        const existing = this.cases.findById(id);
        if (!existing)
            return null;
        const updated = this.cases.close(id, closedBy, reason);
        if (!updated)
            return null;
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'case_closed',
            actorId,
            actorName,
            targetType: 'case',
            targetId: id,
            targetName: existing.caseNumber,
            details: { closedBy, reason }
        });
        return this.enrichCase(updated);
    }
    delete(id, actorId, actorName) {
        const existing = this.cases.findById(id);
        if (!existing)
            return false;
        const result = this.cases.delete(id);
        if (result) {
            this.audit.log({ ipAddress: null, userAgent: null,
                action: 'case_deleted',
                actorId,
                actorName,
                targetType: 'case',
                targetId: id,
                targetName: existing.caseNumber,
                details: {}
            });
        }
        return result;
    }
    addEvidence(caseId, evidence, actorId, actorName) {
        return this.cases.addEvidence(caseId, evidence);
    }
}
exports.CaseService = CaseService;
class WitnessService {
    witnesses;
    cases;
    characters;
    audit;
    db;
    constructor(db) {
        this.db = db || (0, database_1.getDatabaseManager)();
        this.witnesses = new caseRepositories_1.WitnessRepository(this.db);
        this.cases = new caseRepositories_1.CaseRepository(this.db);
        this.characters = new repositories_1.CharacterRepository(this.db);
        this.audit = new caseRepositories_1.AuditRepository(this.db);
    }
    enrichWitness(witness) {
        if (!witness)
            return null;
        const character = this.characters.findById(witness.witnessCharacterId);
        const name = character ? `${character.firstName} ${character.lastName}`.trim() : '';
        return { ...witness, witnessName: name || undefined };
    }
    enrichWitnesses(witnesses) {
        return witnesses.map(w => this.enrichWitness(w));
    }
    submit(data, actorId, actorName) {
        const witness = this.witnesses.create(data);
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'witness_added',
            actorId,
            actorName,
            targetType: 'witness',
            targetId: witness.id,
            targetName: `Witness for case ${data.caseId}`,
            details: { caseId: data.caseId, witnessCharacterId: data.witnessCharacterId }
        });
        return this.enrichWitness(witness);
    }
    findById(id) {
        return this.enrichWitness(this.witnesses.findById(id));
    }
    findByCase(caseId) {
        return this.enrichWitnesses(this.witnesses.findByCase(caseId));
    }
    findByWitness(witnessCharacterId) {
        return this.enrichWitnesses(this.witnesses.findByWitness(witnessCharacterId));
    }
    update(id, updates, actorId, actorName) {
        const witness = this.witnesses.update(id, updates);
        if (!witness)
            return null;
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'witness_updated',
            actorId,
            actorName,
            targetType: 'witness',
            targetId: id,
            targetName: `Witness statement`,
            details: { changes: updates }
        });
        return this.enrichWitness(witness);
    }
    verify(id, actorId, actorName) {
        const witness = this.witnesses.verify(id, actorId);
        if (!witness)
            return null;
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'witness_updated',
            actorId,
            actorName,
            targetType: 'witness',
            targetId: id,
            targetName: `Witness statement`,
            details: { action: 'verified' }
        });
        return this.enrichWitness(witness);
    }
    dispute(id, reason, actorId, actorName) {
        const witness = this.witnesses.dispute(id, actorId, reason);
        if (!witness)
            return null;
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'witness_updated',
            actorId,
            actorName,
            targetType: 'witness',
            targetId: id,
            targetName: `Witness statement`,
            details: { action: 'disputed', reason }
        });
        return this.enrichWitness(witness);
    }
    retract(id, actorId, actorName) {
        const witness = this.witnesses.retract(id, actorId);
        if (!witness)
            return null;
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'witness_updated',
            actorId,
            actorName,
            targetType: 'witness',
            targetId: id,
            targetName: `Witness statement`,
            details: { action: 'retracted' }
        });
        return this.enrichWitness(witness);
    }
    delete(id, actorId, actorName) {
        const result = this.witnesses.delete(id);
        if (result) {
            this.audit.log({ ipAddress: null, userAgent: null,
                action: 'witness_deleted',
                actorId,
                actorName,
                targetType: 'witness',
                targetId: id,
                targetName: `Witness statement`,
                details: {}
            });
        }
        return result;
    }
}
exports.WitnessService = WitnessService;
class AuditService {
    audit;
    config;
    dbManager;
    constructor(db) {
        const dbManager = db || (0, database_1.getDatabaseManager)();
        this.dbManager = dbManager;
        this.audit = new caseRepositories_1.AuditRepository(dbManager);
        this.config = (0, config_1.getConfigManager)(dbManager);
    }
    log(entry) {
        return this.audit.log(entry);
    }
    findAll(filters = {}, page = 1, pageSize = 50) {
        return this.audit.findAll(filters, page, pageSize);
    }
    /**
     * Chronological case timeline derived from the existing audit trail
     * (storage unchanged). Each entry is enriched with a summary key +
     * params for UI localization and a display family for icon/color.
     * The UI falls back to the raw action string when summaryKey is empty.
     */
    getCaseTimeline(caseId) {
        const characters = new repositories_1.CharacterRepository(this.dbManager);
        const nameOf = (id) => {
            if (!id)
                return '';
            const c = characters.findById(String(id));
            return c ? `${c.firstName} ${c.lastName}`.trim() : '';
        };
        const entries = this.audit.findCaseTimeline(caseId, constants_1.DISCIPLINE_CONSTANTS.TIMELINE_MAX_ENTRIES);
        return entries.map(entry => {
            const details = entry.details || {};
            let family = 'update';
            let summaryKey = '';
            const summaryParams = {};
            switch (entry.action) {
                case 'case_created':
                    family = 'create';
                    summaryKey = 'tl_case_created';
                    break;
                case 'case_updated':
                    if (details.changes && details.changes.status) {
                        family = 'status';
                        summaryKey = 'tl_status_changed';
                        summaryParams.status = String(details.changes.status);
                    }
                    else {
                        family = 'update';
                        summaryKey = 'tl_case_updated';
                    }
                    break;
                case 'case_assigned':
                    family = 'update';
                    summaryKey = 'tl_case_assigned';
                    summaryParams.name = nameOf(details.assignedTo) || String(details.assignedTo ?? '—');
                    break;
                case 'case_closed':
                    family = 'close';
                    summaryKey = 'tl_case_closed';
                    break;
                case 'case_deleted':
                    family = 'close';
                    summaryKey = 'tl_case_deleted';
                    break;
                case 'witness_added':
                    family = 'witness';
                    summaryKey = 'tl_witness_added';
                    summaryParams.name = nameOf(details.witnessCharacterId) || entry.actorName || '';
                    break;
                case 'witness_updated':
                    family = 'witness';
                    summaryKey = details.action === 'verified' ? 'tl_witness_verified'
                        : details.action === 'disputed' ? 'tl_witness_disputed'
                            : details.action === 'retracted' ? 'tl_witness_retracted'
                                : 'tl_witness_updated';
                    break;
                case 'witness_deleted':
                    family = 'witness';
                    summaryKey = 'tl_witness_deleted';
                    break;
                default:
                    family = 'update';
                    summaryKey = '';
            }
            const actorName = (entry.actorId ? nameOf(entry.actorId) : '') || entry.actorName || '';
            return {
                id: entry.id,
                action: entry.action,
                family,
                createdAt: entry.createdAt,
                actorId: entry.actorId || null,
                actorName,
                summaryKey,
                summaryParams
            };
        });
    }
    cleanup() {
        const retentionDays = this.config.getAuditRetentionDays();
        return this.audit.cleanup(retentionDays);
    }
}
exports.AuditService = AuditService;
class PermissionService {
    characterService;
    constructor(db) {
        this.characterService = new CharacterService(db);
    }
    checkPermission(characterId, permission) {
        return this.characterService.hasPermission(characterId, permission);
    }
    checkRole(characterId, role) {
        const roles = Array.isArray(role) ? role : [role];
        return roles.some(r => this.characterService.hasRole(characterId, r));
    }
    grantPermission(characterId, permission, grantedBy, expiresAt, reason) {
        return this.characterService.grantPermission(characterId, permission, grantedBy, expiresAt, reason);
    }
    revokePermission(characterId, permission) {
        return this.characterService.revokePermission(characterId, permission);
    }
    assignRole(characterId, role, assignedBy, expiresAt, reason) {
        return this.characterService.assignRole(characterId, role, assignedBy, expiresAt, reason);
    }
    revokeRole(characterId, role) {
        return this.characterService.revokeRole(characterId, role);
    }
    getEffectivePermissions(characterId) {
        return this.characterService.getEffectivePermissions(characterId);
    }
    getRoles(characterId) {
        return this.characterService.getRoles(characterId);
    }
    listRoles() {
        return this.characterService.getRoleCatalog();
    }
    countRoleHolders(role) {
        return this.characterService.countRoleHolders(role);
    }
    seedCustomRoles(rawCustomRoles) {
        return this.characterService.seedCustomRoles(rawCustomRoles);
    }
}
exports.PermissionService = PermissionService;
class AdminService {
    adminProvisions;
    characterService;
    audit;
    db;
    constructor(db) {
        this.db = db || (0, database_1.getDatabaseManager)();
        this.adminProvisions = new repositories_1.AdminProvisionRepository(this.db);
        this.characterService = new CharacterService(this.db);
        this.audit = new caseRepositories_1.AuditRepository(this.db);
    }
    createProvisionSecret(expiresInHours = 24) {
        const secret = (0, utils_1.generateId)() + '-' + (0, utils_1.generateId)();
        const expiresAt = (0, utils_1.now)() + (expiresInHours * 60 * 60 * 1000);
        const { id, secretHash } = this.adminProvisions.create(secret, expiresAt);
        return { id, secret };
    }
    provisionAdmin(secret, characterId) {
        const secretHash = (0, utils_1.hashSecret)(secret);
        const provision = this.adminProvisions.findBySecretHash(secretHash);
        if (!provision) {
            return { success: false, error: 'Invalid or expired provisioning secret' };
        }
        if (provision.usedAt) {
            return { success: false, error: 'Provisioning secret already used' };
        }
        if (provision.expiresAt < (0, utils_1.now)()) {
            return { success: false, error: 'Provisioning secret expired' };
        }
        const character = this.characterService.findById(characterId);
        if (!character) {
            return { success: false, error: 'Character not found' };
        }
        const used = this.adminProvisions.use(provision.id, characterId, characterId);
        if (!used) {
            return { success: false, error: 'Failed to use provisioning secret' };
        }
        this.characterService.assignRole(characterId, 'administrator', characterId, undefined, 'Admin provisioning');
        this.audit.log({ ipAddress: null, userAgent: null,
            action: 'admin_provisioned',
            actorId: characterId,
            actorName: `${character.firstName} ${character.lastName}`,
            targetType: 'system',
            targetId: provision.id,
            targetName: 'Admin provisioning',
            details: { characterId }
        });
        return { success: true };
    }
    cleanupExpiredProvisions() {
        return this.adminProvisions.cleanupExpired();
    }
}
exports.AdminService = AdminService;
