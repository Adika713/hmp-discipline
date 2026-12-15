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
    findByExternal(provider, externalId) {
        return this.characters.findByExternal(provider, externalId);
    }
    findByExternalIdAny(externalId) {
        return this.characters.findByExternalIdAny(externalId);
    }
    lastExternalSyncAt = 0;
    /**
     * Mirror an external provider character into the discipline characters
     * table. Provider identity (name/house/year) is authoritative: an existing
     * row for the same provider identity is refreshed in place, and a legacy
     * placeholder row linked to the same player (e.g. an auto-created
     * "Student") is upgraded in place so its id, roles, and case history are
     * preserved. When the player server id is known it is adopted if free;
     * offline-only mirrors carry a synthetic ext: server id until then.
     */
    mirrorExternal(ext, opts) {
        try {
            if (opts?.playerServerId) {
                const byServer = this.characters.findByServerId(opts.playerServerId);
                const sameExternal = byServer && byServer.externalId === ext.externalId &&
                    (!byServer.characterProvider || byServer.characterProvider === ext.provider);
                if (byServer && (!byServer.externalId || sameExternal)) {
                    return this.refreshFromExternal(byServer, ext, opts) || byServer;
                }
            }
            const byExternal = this.characters.findByExternal(ext.provider, ext.externalId);
            if (byExternal) {
                return this.refreshFromExternal(byExternal, ext, opts) || byExternal;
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
            catch (_) {
                // Lost a uniqueness race: return whichever row now represents them.
                return this.characters.findByExternal(ext.provider, ext.externalId) ||
                    (opts?.playerServerId ? this.characters.findByServerId(opts.playerServerId) : null);
            }
        }
        catch (error) {
            console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] mirrorExternal failed for ${ext.provider}:${ext.externalId}:`, error);
            return null;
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
        return this.characters.update(row.id, updates);
    }
    /** Mirror every character the active external provider exposes. Returns how many were mirrored. */
    syncExternalCharacters(limit = 500, force = false) {
        if (!force && this.lastExternalSyncAt && Date.now() - this.lastExternalSyncAt < 10000)
            return 0;
        const provider = (0, characterProvider_1.getActiveCharacterProvider)();
        if (!provider)
            return 0;
        let mirrored = 0;
        for (const ext of provider.listAll(limit)) {
            if (this.mirrorExternal(ext))
                mirrored++;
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
            const provider = (0, characterProvider_1.getActiveCharacterProvider)();
            const wanted = query.trim().toLowerCase();
            if (provider && wanted) {
                for (const ext of provider.listAll(500)) {
                    const full = `${ext.firstName} ${ext.lastName}`.trim().toLowerCase();
                    if (full.includes(wanted) || ext.firstName.toLowerCase().includes(wanted) ||
                        ext.lastName.toLowerCase().includes(wanted) || ext.externalId.includes(wanted)) {
                        this.mirrorExternal(ext);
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
        const rolePermissions = (0, utils_1.combinePermissions)(roles);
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
        // External provider tier: the person may exist only in the character
        // provider (never linked/mirrored yet). Mirror the match and use its
        // discipline row; never insert raw provider text into FK columns.
        const provider = (0, characterProvider_1.getActiveCharacterProvider)();
        if (provider) {
            const mirror = (ext) => {
                const mirrored = new CharacterService(this.db).mirrorExternal(ext);
                if (!mirrored)
                    throw new Error(`${label} character not found`);
                return mirrored;
            };
            const byExternalId = provider.readByExternalId(raw);
            if (byExternalId)
                return mirror(byExternalId);
            const all = provider.listAll(500);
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
    list(filters = {}, page = 1, pageSize = 25) {
        const safePage = Math.max(1, parseInt(String(page), 10) || 1);
        const safePageSize = Math.max(1, parseInt(String(pageSize), 10) || 25);
        const result = this.cases.findAll(filters, safePage, safePageSize);
        return { ...result, data: result.data.map(c => this.enrichCase(c)) };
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
    constructor(db) {
        const dbManager = db || (0, database_1.getDatabaseManager)();
        this.audit = new caseRepositories_1.AuditRepository(dbManager);
        this.config = (0, config_1.getConfigManager)(dbManager);
    }
    log(entry) {
        return this.audit.log(entry);
    }
    findAll(filters = {}, page = 1, pageSize = 50) {
        return this.audit.findAll(filters, page, pageSize);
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
