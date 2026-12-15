import { DatabaseManager, getDatabaseManager } from '../database';
import { Character, RoleAssignment, PermissionGrant, Role, Permission, RoleInfo, PermissionInfo } from '../../shared/types';
import { generateId, now, hashSecret, verifySecret } from '../../shared/utils';

export class CharacterRepository {
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
  }

  create(character: Omit<Character, 'id' | 'createdAt' | 'updatedAt'>): Character {
    const db = this.db.getConnection();
    const id = generateId();
    const timestamp = now();

    const stmt = db.prepare(`
      INSERT INTO characters (id, server_id, account_id, character_provider, external_id, first_name, last_name, house, year, blood_status, wand_wood, wand_core, wand_length, patronus, bio, avatar_url, is_active, created_at, updated_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      character.serverId,
      character.accountId,
      character.characterProvider ?? null,
      character.externalId ?? null,
      character.firstName,
      character.lastName,
      character.house,
      character.year,
      character.bloodStatus,
      character.wandWood,
      character.wandCore,
      character.wandLength,
      character.patronus,
      character.bio,
      character.avatarUrl,
      character.isActive ? 1 : 0,
      timestamp,
      timestamp,
      character.createdBy
    );

    return this.findById(id)!;
  }

  findById(id: string): Character | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as any;
    return row ? this.mapRow(row) : null;
  }

  findByServerId(serverId: string): Character | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM characters WHERE server_id = ?').get(serverId) as any;
    return row ? this.mapRow(row) : null;
  }

  findByAccountId(accountId: string): Character[] {
    const db = this.db.getConnection();
    const rows = db.prepare('SELECT * FROM characters WHERE account_id = ? ORDER BY created_at DESC').all(accountId) as any[];
    return rows.map(row => this.mapRow(row));
  }

  findByExternal(provider: string, externalId: string): Character | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM characters WHERE character_provider = ? AND external_id = ?').get(provider, externalId) as any;
    return row ? this.mapRow(row) : null;
  }

  findByExternalIdAny(externalId: string): Character | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM characters WHERE external_id = ? ORDER BY created_at ASC LIMIT 1').get(externalId) as any;
    return row ? this.mapRow(row) : null;
  }

  /** Legacy auto-created placeholder rows (no external identity yet), preferring "<nickname> Student" rows. */
  findLegacyPlaceholder(firstName: string): Character | null {
    const db = this.db.getConnection();
    const row = db.prepare(`
      SELECT * FROM characters
      WHERE LOWER(first_name) = LOWER(?) AND external_id IS NULL
      ORDER BY CASE WHEN last_name = 'Student' THEN 0 ELSE 1 END, created_at ASC
      LIMIT 1
    `).get(firstName) as any;
    return row ? this.mapRow(row) : null;
  }

  /**
   * Consolidate two discipline rows for the same person into keepId:
   * every FK reference, role assignment, and permission grant pointing at
   * dropId is moved to keepId (deduplicated), then the drop row is deleted.
   * Used to heal split rows (legacy server-linked row vs provider-mirrored
   * row) created before idempotent mirroring existed.
   */
  mergeCharacters(keepId: string, dropId: string): boolean {
    if (!keepId || !dropId || keepId === dropId) return false;
    const db = this.db.getConnection();
    if (!this.findById(keepId) || !this.findById(dropId)) return false;

    const fkColumns: Array<[string, string]> = [
      ['cases', 'reported_by'],
      ['cases', 'assigned_to'],
      ['cases', 'subject_character_id'],
      ['cases', 'closed_by'],
      ['case_evidence', 'submitted_by'],
      ['case_evidence', 'verified_by'],
      ['witness_statements', 'witness_character_id'],
      ['witness_statements', 'verified_by'],
      ['witness_statements', 'disputed_by'],
      ['witness_statements', 'retracted_by'],
      ['admin_provisions', 'character_id'],
      ['admin_provisions', 'used_by'],
      ['characters', 'created_by']
    ];
    for (const [table, column] of fkColumns) {
      try {
        db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`).run(keepId, dropId);
      } catch (_) {}
    }

    try {
      db.prepare(`
        INSERT INTO character_roles (id, character_id, role_id, assigned_by, assigned_at, expires_at, reason)
        SELECT 'merge-' || id, ?, role_id, assigned_by, assigned_at, expires_at, reason
        FROM character_roles
        WHERE character_id = ? AND role_id NOT IN (SELECT role_id FROM character_roles WHERE character_id = ?)
      `).run(keepId, dropId, keepId);
    } catch (_) {}
    try {
      db.prepare(`
        INSERT INTO character_permissions (id, character_id, permission_id, granted_by, granted_at, expires_at, reason)
        SELECT 'merge-' || id, ?, permission_id, granted_by, granted_at, expires_at, reason
        FROM character_permissions
        WHERE character_id = ? AND permission_id NOT IN (SELECT permission_id FROM character_permissions WHERE character_id = ?)
      `).run(keepId, dropId, keepId);
    } catch (_) {}

    try { db.prepare('DELETE FROM character_roles WHERE character_id = ?').run(dropId); } catch (_) {}
    try { db.prepare('DELETE FROM character_permissions WHERE character_id = ?').run(dropId); } catch (_) {}
    try { db.prepare('DELETE FROM characters WHERE id = ?').run(dropId); } catch (_) { return false; }
    return !this.findById(dropId);
  }

  findAll(activeOnly: boolean = true, limit: number = 100, offset: number = 0): Character[] {
    const db = this.db.getConnection();
    let query = 'SELECT * FROM characters';
    const params: any[] = [];
    
    if (activeOnly) {
      query += ' WHERE is_active = 1';
    }
    query += ' ORDER BY last_name, first_name LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const rows = db.prepare(query).all(...params) as any[];
    return rows.map(row => this.mapRow(row));
  }

  search(query: string, limit: number = 50): Character[] {
    const db = this.db.getConnection();
    const searchTerm = `%${query}%`;
    const rows = db.prepare(`
      SELECT * FROM characters 
      WHERE (first_name LIKE ? OR last_name LIKE ? OR server_id LIKE ?) AND is_active = 1
      ORDER BY last_name, first_name LIMIT ?
    `).all(searchTerm, searchTerm, searchTerm, limit) as any[];
    return rows.map(row => this.mapRow(row));
  }

  update(id: string, updates: Partial<Character>): Character | null {
    const db = this.db.getConnection();
    const existing = this.findById(id);
    if (!existing) return null;

    const allowedFields = [
      'firstName', 'lastName', 'house', 'year', 'bloodStatus', 'wandWood',
      'wandCore', 'wandLength', 'patronus', 'bio', 'avatarUrl', 'isActive', 'accountId',
      'serverId', 'characterProvider', 'externalId'
    ];

    const setClause: string[] = [];
    const params: any[] = [];

    for (const field of allowedFields) {
      if (field in updates && updates[field as keyof Character] !== undefined) {
        const dbField = field.replace(/([A-Z])/g, '_$1').toLowerCase();
        setClause.push(`${dbField} = ?`);
        params.push(updates[field as keyof Character]);
      }
    }

    if (setClause.length === 0) return existing;

    setClause.push('updated_at = ?');
    params.push(now());
    params.push(id);

    db.prepare(`UPDATE characters SET ${setClause.join(', ')} WHERE id = ?`).run(...params);
    return this.findById(id);
  }

  delete(id: string): boolean {
    const db = this.db.getConnection();
    const result = db.prepare('DELETE FROM characters WHERE id = ?').run(id);
    return result.changes > 0;
  }

  setActive(id: string, active: boolean): boolean {
    const db = this.db.getConnection();
    const result = db.prepare('UPDATE characters SET is_active = ?, updated_at = ? WHERE id = ?').run(active ? 1 : 0, now(), id);
    return result.changes > 0;
  }

  getCount(activeOnly: boolean = true): number {
    const db = this.db.getConnection();
    let query = 'SELECT COUNT(*) as count FROM characters';
    if (activeOnly) query += ' WHERE is_active = 1';
    const row = db.prepare(query).get() as any;
    return row?.count || 0;
  }

  private mapRow(row: any): Character {
    return {
      id: row.id,
      serverId: row.server_id,
      accountId: row.account_id,
      characterProvider: row.character_provider ?? null,
      externalId: row.external_id ?? null,
      firstName: row.first_name,
      lastName: row.last_name,
      house: row.house,
      year: row.year,
      bloodStatus: row.blood_status,
      wandWood: row.wand_wood,
      wandCore: row.wand_core,
      wandLength: row.wand_length,
      patronus: row.patronus,
      bio: row.bio,
      avatarUrl: row.avatar_url,
      isActive: row.is_active === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      createdBy: row.created_by
    };
  }
}

export class RoleRepository {
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
  }

  findByName(name: Role): RoleInfo | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM roles WHERE name = ?').get(name) as any;
    return row ? { id: row.id, name: row.name, displayName: row.display_name, description: row.description, hierarchyLevel: row.hierarchy_level, isSystem: row.is_system === 1, createdAt: row.created_at } : null;
  }

  findById(id: string): RoleInfo | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM roles WHERE id = ?').get(id) as any;
    return row ? { id: row.id, name: row.name, displayName: row.display_name, description: row.description, hierarchyLevel: row.hierarchy_level, isSystem: row.is_system === 1, createdAt: row.created_at } : null;
  }

  findAll(): RoleInfo[] {
    const db = this.db.getConnection();
    const rows = db.prepare('SELECT * FROM roles ORDER BY hierarchy_level').all() as any[];
    return rows.map(row => ({ id: row.id, name: row.name, displayName: row.display_name, description: row.description, hierarchyLevel: row.hierarchy_level, isSystem: row.is_system === 1, createdAt: row.created_at }));
  }

  getPermissions(roleId: string): PermissionInfo[] {
    const db = this.db.getConnection();
    const rows = db.prepare(`
      SELECT p.* FROM permissions p
      JOIN role_permissions rp ON p.id = rp.permission_id
      WHERE rp.role_id = ?
    `).all(roleId) as any[];
    return rows.map(row => ({ id: row.id, name: row.name, displayName: row.display_name, description: row.description, category: row.category, createdAt: row.created_at }));
  }

  /**
   * Insert or update a config-defined custom role row (never called for
   * built-in roles). Returns the row info.
   */
  upsertCustomRole(info: { id: string; name: string; displayName: string; description: string | null; hierarchyLevel: number }): RoleInfo | null {
    const db = this.db.getConnection();
    const existing = db.prepare('SELECT id FROM roles WHERE name = ?').get(info.name) as any;
    if (existing) {
      db.prepare('UPDATE roles SET display_name = ?, description = ?, hierarchy_level = ? WHERE name = ?')
        .run(info.displayName, info.description, info.hierarchyLevel, info.name);
    } else {
      db.prepare('INSERT INTO roles (id, name, display_name, description, hierarchy_level, is_system, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
        .run(info.id, info.name, info.displayName, info.description, info.hierarchyLevel, now());
    }
    return this.findByName(info.name as Role);
  }

  /** Replace a role's permission links with the given permission ids. */
  setPermissions(roleId: string, permissionIds: string[]): void {
    const db = this.db.getConnection();
    db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId);
    // NOTE: sql.js statements are single-use in this layer (run() closes
    // the statement), so prepare per insert like the rest of the codebase.
    for (const pid of permissionIds) {
      db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(roleId, pid);
    }
  }
}

export class CharacterRoleRepository {
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
  }

  assign(characterId: string, roleId: string, assignedBy: string, expiresAt?: number, reason?: string): RoleAssignment {
    const db = this.db.getConnection();
    const id = generateId();
    const timestamp = now();

    db.prepare(`
      INSERT INTO character_roles (id, character_id, role_id, assigned_by, assigned_at, expires_at, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, characterId, roleId, assignedBy, timestamp, expiresAt, reason);

    return this.findById(id)!;
  }

  revoke(characterId: string, roleId: string): boolean {
    const db = this.db.getConnection();
    const result = db.prepare('DELETE FROM character_roles WHERE character_id = ? AND role_id = ?').run(characterId, roleId);
    return result.changes > 0;
  }

  findById(id: string): RoleAssignment | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT cr.*, r.name AS role_name FROM character_roles cr LEFT JOIN roles r ON r.id = cr.role_id WHERE cr.id = ?').get(id) as any;
    return row ? this.mapRow(row) : null;
  }

  findByCharacter(characterId: string, activeOnly: boolean = true): RoleAssignment[] {
    const db = this.db.getConnection();
    let query = 'SELECT cr.*, r.name AS role_name FROM character_roles cr LEFT JOIN roles r ON r.id = cr.role_id WHERE cr.character_id = ?';
    const params: any[] = [characterId];
    
    if (activeOnly) {
      query += ' AND (cr.expires_at IS NULL OR cr.expires_at > ?)';
      params.push(now());
    }
    query += ' ORDER BY cr.assigned_at DESC';

    const rows = db.prepare(query).all(...params) as any[];
    return rows.map(row => this.mapRow(row));
  }

  findByRole(roleId: string, activeOnly: boolean = true): RoleAssignment[] {
    const db = this.db.getConnection();
    let query = 'SELECT cr.*, r.name AS role_name FROM character_roles cr LEFT JOIN roles r ON r.id = cr.role_id WHERE cr.role_id = ?';
    const params: any[] = [roleId];
    
    if (activeOnly) {
      query += ' AND (cr.expires_at IS NULL OR cr.expires_at > ?)';
      params.push(now());
    }
    query += ' ORDER BY cr.assigned_at DESC';

    const rows = db.prepare(query).all(...params) as any[];
    return rows.map(row => this.mapRow(row));
  }

  hasRole(characterId: string, roleId: string): boolean {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT 1 FROM character_roles WHERE character_id = ? AND role_id = ? AND (expires_at IS NULL OR expires_at > ?)').get(characterId, roleId, now()) as any;
    return !!row;
  }

  private mapRow(row: any): RoleAssignment {
    return {
      id: row.id,
      characterId: row.character_id,
      role: row.role_name || row.role_id,
      assignedBy: row.assigned_by,
      assignedAt: row.assigned_at,
      expiresAt: row.expires_at,
      reason: row.reason
    };
  }
}

export class CharacterPermissionRepository {
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
  }

  grant(characterId: string, permissionId: string, grantedBy: string, expiresAt?: number, reason?: string): PermissionGrant {
    const db = this.db.getConnection();
    const id = generateId();
    const timestamp = now();

    db.prepare(`
      INSERT INTO character_permissions (id, character_id, permission_id, granted_by, granted_at, expires_at, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, characterId, permissionId, grantedBy, timestamp, expiresAt, reason);

    return this.findById(id)!;
  }

  revoke(characterId: string, permissionId: string): boolean {
    const db = this.db.getConnection();
    const result = db.prepare('DELETE FROM character_permissions WHERE character_id = ? AND permission_id = ?').run(characterId, permissionId);
    return result.changes > 0;
  }

  findById(id: string): PermissionGrant | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT cp.*, p.name AS permission_name FROM character_permissions cp LEFT JOIN permissions p ON p.id = cp.permission_id WHERE cp.id = ?').get(id) as any;
    return row ? this.mapRow(row) : null;
  }

  findByCharacter(characterId: string, activeOnly: boolean = true): PermissionGrant[] {
    const db = this.db.getConnection();
    let query = 'SELECT cp.*, p.name AS permission_name FROM character_permissions cp LEFT JOIN permissions p ON p.id = cp.permission_id WHERE cp.character_id = ?';
    const params: any[] = [characterId];
    
    if (activeOnly) {
      query += ' AND (cp.expires_at IS NULL OR cp.expires_at > ?)';
      params.push(now());
    }
    query += ' ORDER BY cp.granted_at DESC';

    const rows = db.prepare(query).all(...params) as any[];
    return rows.map(row => this.mapRow(row));
  }

  hasPermission(characterId: string, permissionId: string): boolean {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT 1 FROM character_permissions WHERE character_id = ? AND permission_id = ? AND (expires_at IS NULL OR expires_at > ?)').get(characterId, permissionId, now()) as any;
    return !!row;
  }

  private mapRow(row: any): PermissionGrant {
    return {
      id: row.id,
      characterId: row.character_id,
      permission: row.permission_name || row.permission_id,
      grantedBy: row.granted_by,
      grantedAt: row.granted_at,
      expiresAt: row.expires_at,
      reason: row.reason
    };
  }
}

export class AdminProvisionRepository {
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
  }

  create(secret: string, expiresAt: number): { id: string; secretHash: string } {
    const db = this.db.getConnection();
    const id = generateId();
    const secretHash = hashSecret(secret);
    const timestamp = now();

    db.prepare(`
      INSERT INTO admin_provisions (id, secret_hash, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(id, secretHash, timestamp, expiresAt);

    return { id, secretHash };
  }

  findBySecretHash(secretHash: string): { id: string; characterId: string | null; usedAt: number | null; usedBy: string | null; expiresAt: number } | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM admin_provisions WHERE secret_hash = ?').get(secretHash) as any;
    return row ? {
      id: row.id,
      characterId: row.character_id,
      usedAt: row.used_at,
      usedBy: row.used_by,
      expiresAt: row.expires_at
    } : null;
  }

  use(provisionId: string, characterId: string, usedBy: string): boolean {
    const db = this.db.getConnection();
    const result = db.prepare('UPDATE admin_provisions SET character_id = ?, used_at = ?, used_by = ? WHERE id = ? AND used_at IS NULL').run(characterId, now(), usedBy, provisionId);
    return result.changes > 0;
  }

  cleanupExpired(): number {
    const db = this.db.getConnection();
    const result = db.prepare('DELETE FROM admin_provisions WHERE expires_at < ?').run(now());
    return result.changes;
  }
}
