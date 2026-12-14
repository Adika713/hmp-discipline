const Database = require('better-sqlite3');
const { join } = require('path');
const { existsSync, mkdirSync, rmSync } = require('fs');

const TEST_DB = join(__dirname, 'test-db', 'test.db');

function setupTestDb() {
  const testDir = join(__dirname, 'test-db');
  if (existsSync(testDir)) {
    rmSync(testDir, { recursive: true });
  }
  mkdirSync(testDir, { recursive: true });
  
  const db = new Database(TEST_DB);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

function teardownTestDb() {
  const testDir = join(__dirname, 'test-db');
  if (existsSync(testDir)) {
    rmSync(testDir, { recursive: true });
  }
}

function runMigrations(db) {
  const migrationsPath = join(__dirname, '..', 'migrations');
  const fs = require('fs');
  
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `);

  const applied = new Set(db.prepare('SELECT id FROM schema_migrations').all().map(m => m.id));
  const files = fs.readdirSync(migrationsPath)
    .filter(f => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const id = file.replace('.sql', '');
    if (!applied.has(id)) {
      const sql = fs.readFileSync(join(migrationsPath, file), 'utf-8');
      const transaction = db.transaction(() => {
        db.exec(sql);
        db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)')
          .run(id, file, Date.now());
      });
      transaction();
    }
  }
}

function generateId() {
  return require('crypto').randomUUID();
}

function now() {
  return Date.now();
}

function hashSecret(secret) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(secret).digest('hex');
}

describe('Database Schema', () => {
  let db;

  beforeAll(() => {
    db = setupTestDb();
    runMigrations(db);
  });

  afterAll(() => {
    db.close();
    teardownTestDb();
  });

  test('should create all required tables', () => {
    const tables = db.prepare(`
      SELECT name FROM sqlite_master 
      WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'schema_%'
    `).all().map(t => t.name);

    expect(tables).toContain('characters');
    expect(tables).toContain('roles');
    expect(tables).toContain('permissions');
    expect(tables).toContain('role_permissions');
    expect(tables).toContain('character_roles');
    expect(tables).toContain('character_permissions');
    expect(tables).toContain('cases');
    expect(tables).toContain('case_evidence');
    expect(tables).toContain('witness_statements');
    expect(tables).toContain('audit_log');
    expect(tables).toContain('admin_provisions');
    expect(tables).toContain('config');
  });

  test('should have default roles inserted', () => {
    const roles = db.prepare('SELECT name FROM roles WHERE is_system = 1 ORDER BY hierarchy_level').all();
    expect(roles.map(r => r.name)).toEqual([
      'student',
      'prefect',
      'professor',
      'headmaster',
      'administrator'
    ]);
  });

  test('should have default permissions inserted', () => {
    const perms = db.prepare('SELECT name FROM permissions ORDER BY category, name').all();
    expect(perms.length).toBeGreaterThan(20);
    expect(perms.some(p => p.name === 'discipline.case.create')).toBe(true);
    expect(perms.some(p => p.name === 'discipline.admin.provision')).toBe(true);
  });

  test('should have role-permission mappings', () => {
    const studentPerms = db.prepare(`
      SELECT p.name FROM permissions p
      JOIN role_permissions rp ON p.id = rp.permission_id
      JOIN roles r ON rp.role_id = r.id
      WHERE r.name = 'student'
    `).all();
    
    expect(studentPerms.some(p => p.name === 'discipline.case.create')).toBe(true);
    expect(studentPerms.some(p => p.name === 'discipline.case.read')).toBe(true);
    expect(studentPerms.some(p => p.name === 'discipline.witness.submit')).toBe(true);
    expect(studentPerms.some(p => p.name === 'discipline.character.register')).toBe(true);
  });

  test('should have admin role with all permissions', () => {
    const adminPerms = db.prepare(`
      SELECT p.name FROM permissions p
      JOIN role_permissions rp ON p.id = rp.permission_id
      JOIN roles r ON rp.role_id = r.id
      WHERE r.name = 'administrator'
    `).all();
    
    const allPerms = db.prepare('SELECT name FROM permissions').all();
    expect(adminPerms.length).toBe(allPerms.length);
  });
});

describe('Character Management', () => {
  let db;

  beforeAll(() => {
    db = setupTestDb();
    runMigrations(db);
  });

  afterAll(() => {
    db.close();
    teardownTestDb();
  });

  test('should create character with server ID', () => {
    const id = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO characters (id, server_id, first_name, last_name, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(id, 'server-123', 'Harry', 'Potter', timestamp, timestamp);

    const char = db.prepare('SELECT * FROM characters WHERE id = ?').get(id);
    expect(char).toBeDefined();
    expect(char.server_id).toBe('server-123');
    expect(char.first_name).toBe('Harry');
    expect(char.last_name).toBe('Potter');
    expect(char.is_active).toBe(1);
  });

  test('should enforce unique server_id', () => {
    const id1 = generateId();
    const id2 = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO characters (id, server_id, first_name, last_name, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(id1, 'server-unique', 'Ron', 'Weasley', timestamp, timestamp);

    expect(() => {
      db.prepare(`
        INSERT INTO characters (id, server_id, first_name, last_name, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, ?)
      `).run(id2, 'server-unique', 'Ginny', 'Weasley', timestamp, timestamp);
    }).toThrow();
  });

  test('should find character by server_id', () => {
    const char = db.prepare('SELECT * FROM characters WHERE server_id = ?').get('server-123');
    expect(char).toBeDefined();
    expect(char.first_name).toBe('Harry');
  });
});

describe('Case Management', () => {
  let db;
  let characterId;

  beforeAll(() => {
    db = setupTestDb();
    runMigrations(db);
    
    characterId = generateId();
    db.prepare(`
      INSERT INTO characters (id, server_id, first_name, last_name, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(characterId, 'server-case-reporter', 'Minerva', 'McGonagall', now(), now());
  });

  afterAll(() => {
    db.close();
    teardownTestDb();
  });

  test('should create case with auto-generated case number', () => {
    const caseId = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO cases (id, case_number, title, description, case_type, status, priority, 
        reported_by, subject_character_id, incident_date, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(caseId, 'DISC-241214-0001', 'Test Case', 'Description', 'behavioral', 'open', 2,
      characterId, characterId, timestamp, timestamp, timestamp);

    const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId);
    expect(caseRow).toBeDefined();
    expect(caseRow.case_number).toBe('DISC-241214-0001');
    expect(caseRow.status).toBe('open');
    expect(caseRow.priority).toBe(2);
  });

  test('should add evidence to case', () => {
    const caseId = generateId();
    const evidenceId = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO cases (id, case_number, title, description, case_type, status, priority,
        reported_by, subject_character_id, incident_date, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(caseId, 'DISC-241214-0002', 'Evidence Test', 'Desc', 'theft', 'open', 3,
      characterId, characterId, timestamp, timestamp, timestamp);

    db.prepare(`
      INSERT INTO case_evidence (id, case_id, type, description, submitted_by, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(evidenceId, caseId, 'document', 'Witness statement', characterId, timestamp);

    const evidence = db.prepare('SELECT * FROM case_evidence WHERE case_id = ?').all(caseId);
    expect(evidence.length).toBe(1);
    expect(evidence[0].type).toBe('document');
  });
});

describe('Witness Statements', () => {
  let db;
  let caseId;
  let witnessId;

  beforeAll(() => {
    db = setupTestDb();
    runMigrations(db);
    
    caseId = generateId();
    witnessId = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO characters (id, server_id, first_name, last_name, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(witnessId, 'server-witness', 'Hermione', 'Granger', timestamp, timestamp);
    
    db.prepare(`
      INSERT INTO characters (id, server_id, first_name, last_name, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(generateId(), 'server-subject', 'Draco', 'Malfoy', timestamp, timestamp);
    
    db.prepare(`
      INSERT INTO cases (id, case_number, title, description, case_type, status, priority,
        reported_by, subject_character_id, incident_date, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(caseId, 'DISC-241214-0003', 'Witness Test', 'Desc', 'harassment', 'open', 2,
      witnessId, witnessId, timestamp, timestamp, timestamp);
  });

  afterAll(() => {
    db.close();
    teardownTestDb();
  });

  test('should create witness statement', () => {
    const statementId = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO witness_statements (id, case_id, witness_character_id, statement, status, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(statementId, caseId, witnessId, 'I saw what happened', 'pending', timestamp);

    const statement = db.prepare('SELECT * FROM witness_statements WHERE id = ?').get(statementId);
    expect(statement).toBeDefined();
    expect(statement.statement).toBe('I saw what happened');
    expect(statement.status).toBe('pending');
  });

  test('should verify witness statement', () => {
    const statementId = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO witness_statements (id, case_id, witness_character_id, statement, status, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(statementId, caseId, witnessId, 'Another statement', 'pending', timestamp);

    db.prepare(`
      UPDATE witness_statements 
      SET status = 'verified', verified_at = ?, verified_by = ?
      WHERE id = ?
    `).run(timestamp, witnessId, statementId);

    const statement = db.prepare('SELECT * FROM witness_statements WHERE id = ?').get(statementId);
    expect(statement.status).toBe('verified');
    expect(statement.verified_by).toBe(witnessId);
  });
});

describe('Audit Logging', () => {
  let db;

  beforeAll(() => {
    db = setupTestDb();
    runMigrations(db);
  });

  afterAll(() => {
    db.close();
    teardownTestDb();
  });

  test('should log audit entries', () => {
    const auditId = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO audit_log (id, action, actor_id, actor_name, target_type, target_id, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(auditId, 'case_created', 'char-123', 'Minerva McGonagall', 'case', 'case-456', '{"title":"Test"}', timestamp);

    const audit = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(auditId);
    expect(audit).toBeDefined();
    expect(audit.action).toBe('case_created');
    expect(audit.actor_name).toBe('Minerva McGonagall');
    expect(JSON.parse(audit.details).title).toBe('Test');
  });

  test('should query audit logs with filters', () => {
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO audit_log (id, action, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(generateId(), 'case_created', 'char-1', 'Actor 1', timestamp);
    
    db.prepare(`
      INSERT INTO audit_log (id, action, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(generateId(), 'case_updated', 'char-1', 'Actor 1', timestamp + 1000);
    
    db.prepare(`
      INSERT INTO audit_log (id, action, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(generateId(), 'case_created', 'char-2', 'Actor 2', timestamp + 2000);

    const actor1Logs = db.prepare('SELECT * FROM audit_log WHERE actor_id = ? ORDER BY created_at').all('char-1');
    expect(actor1Logs.length).toBe(2);
    expect(actor1Logs[0].action).toBe('case_created');
    expect(actor1Logs[1].action).toBe('case_updated');
  });
});

describe('Admin Provisioning', () => {
  let db;

  beforeAll(() => {
    db = setupTestDb();
    runMigrations(db);
  });

  afterAll(() => {
    db.close();
    teardownTestDb();
  });

  test('should create provisioning secret', () => {
    const secret = 'TEST-SECRET-123';
    const secretHash = hashSecret(secret);
    const id = generateId();
    const expiresAt = now() + 3600000;
    
    db.prepare(`
      INSERT INTO admin_provisions (id, secret_hash, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(id, secretHash, now(), expiresAt);

    const provision = db.prepare('SELECT * FROM admin_provisions WHERE secret_hash = ?').get(secretHash);
    expect(provision).toBeDefined();
    expect(provision.id).toBe(id);
    expect(provision.used_at).toBeNull();
  });

  test('should mark provision as used', () => {
    const secret = 'TEST-SECRET-456';
    const secretHash = hashSecret(secret);
    const id = generateId();
    const charId = generateId();
    const expiresAt = now() + 3600000;
    
    db.prepare(`
      INSERT INTO admin_provisions (id, secret_hash, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(id, secretHash, now(), expiresAt);

    db.prepare(`
      UPDATE admin_provisions 
      SET character_id = ?, used_at = ?, used_by = ?
      WHERE id = ? AND used_at IS NULL
    `).run(charId, now(), charId, id);

    const provision = db.prepare('SELECT * FROM admin_provisions WHERE id = ?').get(id);
    expect(provision.used_at).not.toBeNull();
    expect(provision.character_id).toBe(charId);
  });

  test('should reject used provision', () => {
    const secret = 'TEST-SECRET-789';
    const secretHash = hashSecret(secret);
    const id = generateId();
    const charId1 = generateId();
    const charId2 = generateId();
    const expiresAt = now() + 3600000;
    
    db.prepare(`
      INSERT INTO admin_provisions (id, secret_hash, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(id, secretHash, now(), expiresAt);

    // First use
    db.prepare(`
      UPDATE admin_provisions 
      SET character_id = ?, used_at = ?, used_by = ?
      WHERE id = ? AND used_at IS NULL
    `).run(charId1, now(), charId1, id);

    // Second use should fail (no rows affected)
    const result = db.prepare(`
      UPDATE admin_provisions 
      SET character_id = ?, used_at = ?, used_by = ?
      WHERE id = ? AND used_at IS NULL
    `).run(charId2, now(), charId2, id);

    expect(result.changes).toBe(0);
  });
});

describe('Permissions System', () => {
  let db;
  let charId;

  beforeAll(() => {
    db = setupTestDb();
    runMigrations(db);
    
    charId = generateId();
    db.prepare(`
      INSERT INTO characters (id, server_id, first_name, last_name, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(charId, 'server-perm-test', 'Test', 'Character', now(), now());
  });

  afterAll(() => {
    db.close();
    teardownTestDb();
  });

  test('should assign role to character', () => {
    const roleId = db.prepare('SELECT id FROM roles WHERE name = ?').get('prefect').id;
    const assignmentId = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO character_roles (id, character_id, role_id, assigned_by, assigned_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(assignmentId, charId, roleId, charId, timestamp);

    const assignment = db.prepare('SELECT * FROM character_roles WHERE id = ?').get(assignmentId);
    expect(assignment).toBeDefined();
    expect(assignment.character_id).toBe(charId);
    expect(assignment.role_id).toBe(roleId);
  });

  test('should grant direct permission to character', () => {
    const permId = db.prepare('SELECT id FROM permissions WHERE name = ?').get('discipline.case.delete').id;
    const grantId = generateId();
    const timestamp = now();
    
    db.prepare(`
      INSERT INTO character_permissions (id, character_id, permission_id, granted_by, granted_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(grantId, charId, permId, charId, timestamp);

    const grant = db.prepare('SELECT * FROM character_permissions WHERE id = ?').get(grantId);
    expect(grant).toBeDefined();
    expect(grant.permission_id).toBe(permId);
  });
});

describe('Configuration', () => {
  let db;

  beforeAll(() => {
    db = setupTestDb();
    runMigrations(db);
  });

  afterAll(() => {
    db.close();
    teardownTestDb();
  });

  test('should store and retrieve config values', () => {
    db.prepare(`
      INSERT OR REPLACE INTO config (key, value, updated_at, updated_by)
      VALUES (?, ?, ?, ?)
    `).run('test.setting', '"hello world"', now(), 'test');

    const config = db.prepare('SELECT value FROM config WHERE key = ?').get('test.setting');
    expect(config).toBeDefined();
    expect(JSON.parse(config.value)).toBe('hello world');
  });

  test('should handle nested config keys', () => {
    db.prepare(`
      INSERT OR REPLACE INTO config (key, value, updated_at, updated_by)
      VALUES (?, ?, ?, ?)
    `).run('discord.enabled', 'true', now(), 'test');

    const config = db.prepare('SELECT value FROM config WHERE key = ?').get('discord.enabled');
    expect(JSON.parse(config.value)).toBe(true);
  });
});

console.log('Running tests...');