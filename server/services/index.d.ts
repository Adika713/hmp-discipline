import { DatabaseManager } from '../database';
import { Character, Role, RoleAssignment, PermissionGrant, Case, WitnessStatement, AuditLog, PaginatedResponse, Permission, CaseFilters, AuditFilters } from '../../shared/types';
export declare class CharacterService {
    private characters;
    private roles;
    private characterRoles;
    private characterPermissions;
    private db;
    constructor(db?: DatabaseManager);
    register(data: Omit<Character, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'> & {
        createdBy?: string;
    }): Character;
    private assignDefaultRole;
    findById(id: string): Character | null;
    findByServerId(serverId: string): Character | null;
    findByAccountId(accountId: string): Character[];
    getProfile(characterId: string): (Character & {
        roles: Role[];
        permissions: Permission[];
        caseCount: number;
        witnessCount: number;
    }) | null;
    search(query: string, limit?: number): Character[];
    list(activeOnly?: boolean, page?: number, pageSize?: number): PaginatedResponse<Character>;
    update(characterId: string, updates: Partial<Character>): Character | null;
    delete(characterId: string): boolean;
    setActive(characterId: string, active: boolean): boolean;
    assignRole(characterId: string, roleName: Role, assignedBy: string, expiresAt?: number, reason?: string): RoleAssignment | null;
    revokeRole(characterId: string, roleName: Role): boolean;
    getRoles(characterId: string): RoleAssignment[];
    hasRole(characterId: string, roleName: Role): boolean;
    grantPermission(characterId: string, permissionName: Permission, grantedBy: string, expiresAt?: number, reason?: string): PermissionGrant | null;
    revokePermission(characterId: string, permissionName: Permission): boolean;
    getPermissions(characterId: string): PermissionGrant[];
    getEffectivePermissions(characterId: string): Permission[];
    hasPermission(characterId: string, permission: string | string[]): boolean;
    getAllRoles(): Role[];
    getRolePermissions(roleName: Role): Permission[];
}
export declare class CaseService {
    private cases;
    private characters;
    private audit;
    private config;
    private db;
    constructor(db?: DatabaseManager);
    create(data: Omit<Case, 'id' | 'caseNumber' | 'createdAt' | 'updatedAt' | 'closedAt' | 'closedBy' | 'closureReason'>, actorId: string, actorName: string): Case;
    findById(id: string): Case | null;
    findByCaseNumber(caseNumber: string): Case | null;
    list(filters?: CaseFilters, page?: number, pageSize?: number): PaginatedResponse<Case>;
    update(id: string, updates: Partial<Case>, actorId: string, actorName: string): Case | null;
    assign(id: string, assignedTo: string | null, actorId: string, actorName: string): Case | null;
    close(id: string, closedBy: string, reason: string, actorId: string, actorName: string): Case | null;
    delete(id: string, actorId: string, actorName: string): boolean;
    addEvidence(caseId: string, evidence: Omit<any, 'id' | 'caseId' | 'submittedAt' | 'isVerified' | 'verifiedBy' | 'verifiedAt'>[], actorId: string, actorName: string): any[];
}
export declare class WitnessService {
    private witnesses;
    private cases;
    private audit;
    private db;
    constructor(db?: DatabaseManager);
    submit(data: Omit<WitnessStatement, 'id' | 'submittedAt' | 'verifiedAt' | 'verifiedBy' | 'disputedAt' | 'disputedBy' | 'disputeReason' | 'retractedAt' | 'retractedBy'>, actorId: string, actorName: string): WitnessStatement;
    findById(id: string): WitnessStatement | null;
    findByCase(caseId: string): WitnessStatement[];
    findByWitness(witnessCharacterId: string): WitnessStatement[];
    update(id: string, updates: Partial<WitnessStatement>, actorId: string, actorName: string): WitnessStatement | null;
    verify(id: string, actorId: string, actorName: string): WitnessStatement | null;
    dispute(id: string, reason: string, actorId: string, actorName: string): WitnessStatement | null;
    retract(id: string, actorId: string, actorName: string): WitnessStatement | null;
    delete(id: string, actorId: string, actorName: string): boolean;
}
export declare class AuditService {
    private audit;
    private config;
    constructor(db?: DatabaseManager);
    log(entry: Omit<AuditLog, 'id' | 'createdAt'>): AuditLog;
    findAll(filters?: AuditFilters, page?: number, pageSize?: number): PaginatedResponse<AuditLog>;
    cleanup(): number;
}
export declare class PermissionService {
    private characterService;
    constructor(db?: DatabaseManager);
    checkPermission(characterId: string, permission: string | string[]): boolean;
    checkRole(characterId: string, role: string | string[]): boolean;
    grantPermission(characterId: string, permission: string, grantedBy: string, expiresAt?: number, reason?: string): PermissionGrant | null;
    revokePermission(characterId: string, permission: string): boolean;
    assignRole(characterId: string, role: string, assignedBy: string, expiresAt?: number, reason?: string): RoleAssignment | null;
    revokeRole(characterId: string, role: string): boolean;
    getEffectivePermissions(characterId: string): Permission[];
    getRoles(characterId: string): RoleAssignment[];
}
export declare class AdminService {
    private adminProvisions;
    private characterService;
    private audit;
    private db;
    constructor(db?: DatabaseManager);
    createProvisionSecret(expiresInHours?: number): {
        id: string;
        secret: string;
    };
    provisionAdmin(secret: string, characterId: string): {
        success: boolean;
        error?: string;
    };
    cleanupExpiredProvisions(): number;
}
//# sourceMappingURL=index.d.ts.map