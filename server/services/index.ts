import { CharacterRepository, RoleRepository, CharacterRoleRepository, CharacterPermissionRepository, AdminProvisionRepository } from '../database/repositories';
import { CaseRepository, WitnessRepository, AuditRepository } from '../database/caseRepositories';
import { ConfigManager, getConfigManager } from '../config';
import { DatabaseManager, getDatabaseManager } from '../database';
import { Character, Role, RoleAssignment, PermissionGrant, Case, WitnessStatement, AuditLog, PaginatedResponse, Permission, CaseFilters, AuditFilters, RoleInfo, PermissionInfo } from '../../shared/types';
import { generateId, now, hashSecret, verifySecret, createSuccessResponse, createErrorResponse, hasPermission, combinePermissions, getRolePermissions, validateCharacterInput } from '../../shared/utils';
import { DISCIPLINE_CONSTANTS } from '../../shared/constants';

export class CharacterService {
  private characters: CharacterRepository;
  private roles: RoleRepository;
  private characterRoles: CharacterRoleRepository;
  private characterPermissions: CharacterPermissionRepository;
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
    this.characters = new CharacterRepository(this.db);
    this.roles = new RoleRepository(this.db);
    this.characterRoles = new CharacterRoleRepository(this.db);
    this.characterPermissions = new CharacterPermissionRepository(this.db);
  }

  register(data: Omit<Character, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'> & { createdBy?: string }): Character {
    const validation = validateCharacterInput(data);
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

  private assignDefaultRole(characterId: string): void {
    const studentRole = this.roles.findByName('student');
    if (studentRole) {
      this.characterRoles.assign(characterId, studentRole.id, characterId, undefined, 'Default role assignment');
    }
  }

  findById(id: string): Character | null {
    return this.characters.findById(id);
  }

  findByServerId(serverId: string): Character | null {
    return this.characters.findByServerId(serverId);
  }

  findByAccountId(accountId: string): Character[] {
    return this.characters.findByAccountId(accountId);
  }

  getProfile(characterId: string): Character & { roles: Role[]; permissions: Permission[]; caseCount: number; witnessCount: number } | null {
    const character = this.characters.findById(characterId);
    if (!character) return null;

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

  search(query: string, limit: number = 50): Character[] {
    return this.characters.search(query, limit);
  }

  list(activeOnly: boolean = true, page: number = 1, pageSize: number = 25): PaginatedResponse<Character> {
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

  update(characterId: string, updates: Partial<Character>): Character | null {
    return this.characters.update(characterId, updates);
  }

  delete(characterId: string): boolean {
    return this.characters.delete(characterId);
  }

  setActive(characterId: string, active: boolean): boolean {
    return this.characters.setActive(characterId, active);
  }

  assignRole(characterId: string, roleName: Role, assignedBy: string, expiresAt?: number, reason?: string): RoleAssignment | null {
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

  revokeRole(characterId: string, roleName: Role): boolean {
    const role = this.roles.findByName(roleName);
    if (!role) return false;
    return this.characterRoles.revoke(characterId, role.id);
  }

  getRoles(characterId: string): RoleAssignment[] {
    return this.characterRoles.findByCharacter(characterId);
  }

  hasRole(characterId: string, roleName: Role): boolean {
    const role = this.roles.findByName(roleName);
    if (!role) return false;
    return this.characterRoles.hasRole(characterId, role.id);
  }

  grantPermission(characterId: string, permissionName: Permission, grantedBy: string, expiresAt?: number, reason?: string): PermissionGrant | null {
    const db = this.db.getConnection();
    const permRow = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permissionName) as any;
    if (!permRow) {
      throw new Error(`Permission '${permissionName}' not found`);
    }

    const character = this.characters.findById(characterId);
    if (!character) {
      throw new Error('Character not found');
    }

    return this.characterPermissions.grant(characterId, permRow.id, grantedBy, expiresAt, reason);
  }

  revokePermission(characterId: string, permissionName: Permission): boolean {
    const db = this.db.getConnection();
    const permRow = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permissionName) as any;
    if (!permRow) return false;
    return this.characterPermissions.revoke(characterId, permRow.id);
  }

  getPermissions(characterId: string): PermissionGrant[] {
    return this.characterPermissions.findByCharacter(characterId);
  }

  getEffectivePermissions(characterId: string): Permission[] {
    const roleAssignments = this.characterRoles.findByCharacter(characterId);
    const roles = roleAssignments.map(r => r.role);
    const rolePermissions = combinePermissions(roles);
    
    const directPermissions = this.characterPermissions.findByCharacter(characterId).map(p => p.permission);
    
    const allPermissions = new Set([...rolePermissions, ...directPermissions]);
    return Array.from(allPermissions);
  }

  hasPermission(characterId: string, permission: string | string[]): boolean {
    const permissions = this.getEffectivePermissions(characterId);
    return hasPermission(permissions, permission);
  }

  getAllRoles(): Role[] {
    return this.roles.findAll().map(r => r.name);
  }

  getRolePermissions(roleName: Role): Permission[] {
    const role = this.roles.findByName(roleName);
    if (!role) return [];
    return this.roles.getPermissions(role.id).map(p => p.name);
  }
}

export class CaseService {
  private cases: CaseRepository;
  private characters: CharacterRepository;
  private audit: AuditRepository;
  private config: ConfigManager;
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
    this.cases = new CaseRepository(this.db);
    this.characters = new CharacterRepository(this.db);
    this.audit = new AuditRepository(this.db);
    this.config = getConfigManager(this.db);
  }

  create(data: Omit<Case, 'id' | 'caseNumber' | 'createdAt' | 'updatedAt' | 'closedAt' | 'closedBy' | 'closureReason'>, actorId: string, actorName: string): Case {
    if (!data.reportedBy || !this.characters.findById(data.reportedBy)) {
      throw new Error('Reporter character not found');
    }
    if (!data.subjectCharacterId || !this.characters.findById(data.subjectCharacterId)) {
      throw new Error('Subject character not found');
    }
    if (data.assignedTo && !this.characters.findById(data.assignedTo)) {
      throw new Error('Assignee character not found');
    }
    const caseData = this.cases.create(data);
    
    this.audit.log({ ipAddress: null, userAgent: null,
      action: 'case_created',
      actorId,
      actorName,
      targetType: 'case',
      targetId: caseData.id,
      targetName: caseData.caseNumber,
      details: { title: caseData.title, caseType: caseData.caseType, priority: caseData.priority }
    });

    return caseData;
  }

  findById(id: string): Case | null {
    return this.cases.findById(id);
  }

  findByCaseNumber(caseNumber: string): Case | null {
    return this.cases.findByCaseNumber(caseNumber);
  }

  list(filters: CaseFilters = {}, page: number = 1, pageSize: number = 25): PaginatedResponse<Case> {
    const safePage = Math.max(1, parseInt(String(page), 10) || 1);
    const safePageSize = Math.max(1, parseInt(String(pageSize), 10) || 25);
    return this.cases.findAll(filters, safePage, safePageSize);
  }

  update(id: string, updates: Partial<Case>, actorId: string, actorName: string): Case | null {
    const existing = this.cases.findById(id);
    if (!existing) return null;

    const updated = this.cases.update(id, updates);
    if (!updated) return null;

    this.audit.log({ ipAddress: null, userAgent: null,
      action: 'case_updated',
      actorId,
      actorName,
      targetType: 'case',
      targetId: id,
      targetName: existing.caseNumber,
      details: { changes: updates }
    });

    return updated;
  }

  assign(id: string, assignedTo: string | null, actorId: string, actorName: string): Case | null {
    const existing = this.cases.findById(id);
    if (!existing) return null;

    const updated = this.cases.assign(id, assignedTo);
    if (!updated) return null;

    this.audit.log({ ipAddress: null, userAgent: null,
      action: 'case_assigned',
      actorId,
      actorName,
      targetType: 'case',
      targetId: id,
      targetName: existing.caseNumber,
      details: { assignedTo }
    });

    return updated;
  }

  close(id: string, closedBy: string, reason: string, actorId: string, actorName: string): Case | null {
    const existing = this.cases.findById(id);
    if (!existing) return null;

    const updated = this.cases.close(id, closedBy, reason);
    if (!updated) return null;

    this.audit.log({ ipAddress: null, userAgent: null,
      action: 'case_closed',
      actorId,
      actorName,
      targetType: 'case',
      targetId: id,
      targetName: existing.caseNumber,
      details: { closedBy, reason }
    });

    return updated;
  }

  delete(id: string, actorId: string, actorName: string): boolean {
    const existing = this.cases.findById(id);
    if (!existing) return false;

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

  addEvidence(caseId: string, evidence: Omit<any, 'id' | 'caseId' | 'submittedAt' | 'isVerified' | 'verifiedBy' | 'verifiedAt'>[], actorId: string, actorName: string): any[] {
    return this.cases.addEvidence(caseId, evidence);
  }
}

export class WitnessService {
  private witnesses: WitnessRepository;
  private cases: CaseRepository;
  private audit: AuditRepository;
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
    this.witnesses = new WitnessRepository(this.db);
    this.cases = new CaseRepository(this.db);
    this.audit = new AuditRepository(this.db);
  }

  submit(data: Omit<WitnessStatement, 'id' | 'submittedAt' | 'verifiedAt' | 'verifiedBy' | 'disputedAt' | 'disputedBy' | 'disputeReason' | 'retractedAt' | 'retractedBy'>, actorId: string, actorName: string): WitnessStatement {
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

    return witness;
  }

  findById(id: string): WitnessStatement | null {
    return this.witnesses.findById(id);
  }

  findByCase(caseId: string): WitnessStatement[] {
    return this.witnesses.findByCase(caseId);
  }

  findByWitness(witnessCharacterId: string): WitnessStatement[] {
    return this.witnesses.findByWitness(witnessCharacterId);
  }

  update(id: string, updates: Partial<WitnessStatement>, actorId: string, actorName: string): WitnessStatement | null {
    const witness = this.witnesses.update(id, updates);
    if (!witness) return null;

    this.audit.log({ ipAddress: null, userAgent: null,
      action: 'witness_updated',
      actorId,
      actorName,
      targetType: 'witness',
      targetId: id,
      targetName: `Witness statement`,
      details: { changes: updates }
    });

    return witness;
  }

  verify(id: string, actorId: string, actorName: string): WitnessStatement | null {
    const witness = this.witnesses.verify(id, actorId);
    if (!witness) return null;

    this.audit.log({ ipAddress: null, userAgent: null,
      action: 'witness_updated',
      actorId,
      actorName,
      targetType: 'witness',
      targetId: id,
      targetName: `Witness statement`,
      details: { action: 'verified' }
    });

    return witness;
  }

  dispute(id: string, reason: string, actorId: string, actorName: string): WitnessStatement | null {
    const witness = this.witnesses.dispute(id, actorId, reason);
    if (!witness) return null;

    this.audit.log({ ipAddress: null, userAgent: null,
      action: 'witness_updated',
      actorId,
      actorName,
      targetType: 'witness',
      targetId: id,
      targetName: `Witness statement`,
      details: { action: 'disputed', reason }
    });

    return witness;
  }

  retract(id: string, actorId: string, actorName: string): WitnessStatement | null {
    const witness = this.witnesses.retract(id, actorId);
    if (!witness) return null;

    this.audit.log({ ipAddress: null, userAgent: null,
      action: 'witness_updated',
      actorId,
      actorName,
      targetType: 'witness',
      targetId: id,
      targetName: `Witness statement`,
      details: { action: 'retracted' }
    });

    return witness;
  }

  delete(id: string, actorId: string, actorName: string): boolean {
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

export class AuditService {
  private audit: AuditRepository;
  private config: ConfigManager;

  constructor(db?: DatabaseManager) {
    const dbManager = db || getDatabaseManager();
    this.audit = new AuditRepository(dbManager);
    this.config = getConfigManager(dbManager);
  }

  log(entry: Omit<AuditLog, 'id' | 'createdAt'>): AuditLog {
    return this.audit.log(entry);
  }

  findAll(filters: AuditFilters = {}, page: number = 1, pageSize: number = 50): PaginatedResponse<AuditLog> {
    return this.audit.findAll(filters, page, pageSize);
  }

  cleanup(): number {
    const retentionDays = this.config.getAuditRetentionDays();
    return this.audit.cleanup(retentionDays);
  }
}

export class PermissionService {
  private characterService: CharacterService;

  constructor(db?: DatabaseManager) {
    this.characterService = new CharacterService(db);
  }

  checkPermission(characterId: string, permission: string | string[]): boolean {
    return this.characterService.hasPermission(characterId, permission);
  }

  checkRole(characterId: string, role: string | string[]): boolean {
    const roles = Array.isArray(role) ? role : [role];
    return roles.some(r => this.characterService.hasRole(characterId, r));
  }

  grantPermission(characterId: string, permission: string, grantedBy: string, expiresAt?: number, reason?: string): PermissionGrant | null {
    return this.characterService.grantPermission(characterId, permission, grantedBy, expiresAt, reason);
  }

  revokePermission(characterId: string, permission: string): boolean {
    return this.characterService.revokePermission(characterId, permission);
  }

  assignRole(characterId: string, role: string, assignedBy: string, expiresAt?: number, reason?: string): RoleAssignment | null {
    return this.characterService.assignRole(characterId, role, assignedBy, expiresAt, reason);
  }

  revokeRole(characterId: string, role: string): boolean {
    return this.characterService.revokeRole(characterId, role);
  }

  getEffectivePermissions(characterId: string): Permission[] {
    return this.characterService.getEffectivePermissions(characterId);
  }

  getRoles(characterId: string): RoleAssignment[] {
    return this.characterService.getRoles(characterId);
  }
}

export class AdminService {
  private adminProvisions: AdminProvisionRepository;
  private characterService: CharacterService;
  private audit: AuditRepository;
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
    this.adminProvisions = new AdminProvisionRepository(this.db);
    this.characterService = new CharacterService(this.db);
    this.audit = new AuditRepository(this.db);
  }

  createProvisionSecret(expiresInHours: number = 24): { id: string; secret: string } {
    const secret = generateId() + '-' + generateId();
    const expiresAt = now() + (expiresInHours * 60 * 60 * 1000);
    const { id, secretHash } = this.adminProvisions.create(secret, expiresAt);
    return { id, secret };
  }

  provisionAdmin(secret: string, characterId: string): { success: boolean; error?: string } {
    const secretHash = hashSecret(secret);
    const provision = this.adminProvisions.findBySecretHash(secretHash);

    if (!provision) {
      return { success: false, error: 'Invalid or expired provisioning secret' };
    }

    if (provision.usedAt) {
      return { success: false, error: 'Provisioning secret already used' };
    }

    if (provision.expiresAt < now()) {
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

  cleanupExpiredProvisions(): number {
    return this.adminProvisions.cleanupExpired();
  }
}
