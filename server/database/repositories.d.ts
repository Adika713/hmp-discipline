import { DatabaseManager } from '../database';
import { Character, RoleAssignment, PermissionGrant, Role, RoleInfo, PermissionInfo } from '../../shared/types';
export declare class CharacterRepository {
    private db;
    constructor(db?: DatabaseManager);
    create(character: Omit<Character, 'id' | 'createdAt' | 'updatedAt'>): Character;
    findById(id: string): Character | null;
    findByServerId(serverId: string): Character | null;
    findByAccountId(accountId: string): Character[];
    findAll(activeOnly?: boolean, limit?: number, offset?: number): Character[];
    search(query: string, limit?: number): Character[];
    update(id: string, updates: Partial<Character>): Character | null;
    delete(id: string): boolean;
    setActive(id: string, active: boolean): boolean;
    getCount(activeOnly?: boolean): number;
    private mapRow;
}
export declare class RoleRepository {
    private db;
    constructor(db?: DatabaseManager);
    findByName(name: Role): RoleInfo | null;
    findById(id: string): RoleInfo | null;
    findAll(): RoleInfo[];
    getPermissions(roleId: string): PermissionInfo[];
}
export declare class CharacterRoleRepository {
    private db;
    constructor(db?: DatabaseManager);
    assign(characterId: string, roleId: string, assignedBy: string, expiresAt?: number, reason?: string): RoleAssignment;
    revoke(characterId: string, roleId: string): boolean;
    findById(id: string): RoleAssignment | null;
    findByCharacter(characterId: string, activeOnly?: boolean): RoleAssignment[];
    findByRole(roleId: string, activeOnly?: boolean): RoleAssignment[];
    hasRole(characterId: string, roleId: string): boolean;
    private mapRow;
}
export declare class CharacterPermissionRepository {
    private db;
    constructor(db?: DatabaseManager);
    grant(characterId: string, permissionId: string, grantedBy: string, expiresAt?: number, reason?: string): PermissionGrant;
    revoke(characterId: string, permissionId: string): boolean;
    findById(id: string): PermissionGrant | null;
    findByCharacter(characterId: string, activeOnly?: boolean): PermissionGrant[];
    hasPermission(characterId: string, permissionId: string): boolean;
    private mapRow;
}
export declare class AdminProvisionRepository {
    private db;
    constructor(db?: DatabaseManager);
    create(secret: string, expiresAt: number): {
        id: string;
        secretHash: string;
    };
    findBySecretHash(secretHash: string): {
        id: string;
        characterId: string | null;
        usedAt: number | null;
        usedBy: string | null;
        expiresAt: number;
    } | null;
    use(provisionId: string, characterId: string, usedBy: string): boolean;
    cleanupExpired(): number;
}
//# sourceMappingURL=repositories.d.ts.map