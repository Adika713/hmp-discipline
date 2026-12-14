-- Migration 001: Initial schema
-- Creates all core tables for the Hogwarts Discipline system

-- Characters table
CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL UNIQUE,
  account_id TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  house TEXT,
  year INTEGER,
  blood_status TEXT,
  wand_wood TEXT,
  wand_core TEXT,
  wand_length REAL,
  patronus TEXT,
  bio TEXT,
  avatar_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  created_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_characters_server_id ON characters(server_id);
CREATE INDEX IF NOT EXISTS idx_characters_account_id ON characters(account_id);
CREATE INDEX IF NOT EXISTS idx_characters_name ON characters(last_name, first_name);
CREATE INDEX IF NOT EXISTS idx_characters_active ON characters(is_active);

-- Roles table
CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  description TEXT,
  hierarchy_level INTEGER NOT NULL DEFAULT 0,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Permissions table
CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Role permissions mapping
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL,
  permission_id TEXT NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);

-- Character roles
CREATE TABLE IF NOT EXISTS character_roles (
  id TEXT PRIMARY KEY,
  character_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  assigned_by TEXT NOT NULL,
  assigned_at INTEGER NOT NULL,
  expires_at INTEGER,
  reason TEXT,
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_by) REFERENCES characters(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_character_roles_character ON character_roles(character_id);
CREATE INDEX IF NOT EXISTS idx_character_roles_role ON character_roles(role_id);
CREATE INDEX IF NOT EXISTS idx_character_roles_active ON character_roles(character_id, expires_at);

-- Character permissions (direct grants)
CREATE TABLE IF NOT EXISTS character_permissions (
  id TEXT PRIMARY KEY,
  character_id TEXT NOT NULL,
  permission_id TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  expires_at INTEGER,
  reason TEXT,
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE,
  FOREIGN KEY (granted_by) REFERENCES characters(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_character_permissions_character ON character_permissions(character_id);
CREATE INDEX IF NOT EXISTS idx_character_permissions_permission ON character_permissions(permission_id);
CREATE INDEX IF NOT EXISTS idx_character_permissions_active ON character_permissions(character_id, expires_at);

-- Cases table
CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY,
  case_number TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  case_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  priority INTEGER NOT NULL DEFAULT 2,
  reported_by TEXT NOT NULL,
  assigned_to TEXT,
  subject_character_id TEXT NOT NULL,
  incident_date INTEGER NOT NULL,
  incident_location TEXT,
  is_confidential INTEGER NOT NULL DEFAULT 0,
  closed_at INTEGER,
  closed_by TEXT,
  closure_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (reported_by) REFERENCES characters(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to) REFERENCES characters(id) ON DELETE SET NULL,
  FOREIGN KEY (subject_character_id) REFERENCES characters(id) ON DELETE CASCADE,
  FOREIGN KEY (closed_by) REFERENCES characters(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_cases_number ON cases(case_number);
CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
CREATE INDEX IF NOT EXISTS idx_cases_priority ON cases(priority);
CREATE INDEX IF NOT EXISTS idx_cases_reported_by ON cases(reported_by);
CREATE INDEX IF NOT EXISTS idx_cases_assigned_to ON cases(assigned_to);
CREATE INDEX IF NOT EXISTS idx_cases_subject ON cases(subject_character_id);
CREATE INDEX IF NOT EXISTS idx_cases_created ON cases(created_at);
CREATE INDEX IF NOT EXISTS idx_cases_type ON cases(case_type);

-- Case evidence
CREATE TABLE IF NOT EXISTS case_evidence (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  type TEXT NOT NULL,
  description TEXT NOT NULL,
  file_url TEXT,
  submitted_by TEXT NOT NULL,
  submitted_at INTEGER NOT NULL,
  is_verified INTEGER NOT NULL DEFAULT 0,
  verified_by TEXT,
  verified_at INTEGER,
  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
  FOREIGN KEY (submitted_by) REFERENCES characters(id) ON DELETE SET NULL,
  FOREIGN KEY (verified_by) REFERENCES characters(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_case_evidence_case ON case_evidence(case_id);

-- Witness statements
CREATE TABLE IF NOT EXISTS witness_statements (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  witness_character_id TEXT NOT NULL,
  statement TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  submitted_at INTEGER NOT NULL,
  verified_at INTEGER,
  verified_by TEXT,
  disputed_at INTEGER,
  disputed_by TEXT,
  dispute_reason TEXT,
  retracted_at INTEGER,
  retracted_by TEXT,
  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
  FOREIGN KEY (witness_character_id) REFERENCES characters(id) ON DELETE CASCADE,
  FOREIGN KEY (verified_by) REFERENCES characters(id) ON DELETE SET NULL,
  FOREIGN KEY (disputed_by) REFERENCES characters(id) ON DELETE SET NULL,
  FOREIGN KEY (retracted_by) REFERENCES characters(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_witness_case ON witness_statements(case_id);
CREATE INDEX IF NOT EXISTS idx_witness_character ON witness_statements(witness_character_id);
CREATE INDEX IF NOT EXISTS idx_witness_status ON witness_statements(status);

-- Audit log
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  target_name TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_log(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

-- Admin provisioning
CREATE TABLE IF NOT EXISTS admin_provisions (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL UNIQUE,
  character_id TEXT,
  used_at INTEGER,
  used_by TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE SET NULL,
  FOREIGN KEY (used_by) REFERENCES characters(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_provisions_secret ON admin_provisions(secret_hash);
CREATE INDEX IF NOT EXISTS idx_admin_provisions_active ON admin_provisions(expires_at, used_at);

-- Configuration
CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);

-- Schema version tracking
CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  applied_at INTEGER NOT NULL,
  description TEXT
);

-- Insert default roles
INSERT OR IGNORE INTO roles (id, name, display_name, description, hierarchy_level, is_system, created_at) VALUES
  ('role_student', 'student', 'Student', 'Default student role', 1, 1, 0),
  ('role_prefect', 'prefect', 'Prefect', 'Student leader with disciplinary authority', 2, 1, 0),
  ('role_professor', 'professor', 'Professor', 'Faculty member with full disciplinary authority', 3, 1, 0),
  ('role_headmaster', 'headmaster', 'Headmaster', 'School leadership with supreme authority', 4, 1, 0),
  ('role_administrator', 'administrator', 'Administrator', 'System administrator with full access', 5, 1, 0);

-- Insert default permissions
INSERT OR IGNORE INTO permissions (id, name, display_name, description, category, created_at) VALUES
  -- Case permissions
  ('perm_case_create', 'discipline.case.create', 'Create Cases', 'Create new disciplinary cases', 'cases', 0),
  ('perm_case_read', 'discipline.case.read', 'Read Cases', 'View cases involving own character', 'cases', 0),
  ('perm_case_read_all', 'discipline.case.read_all', 'Read All Cases', 'View all disciplinary cases', 'cases', 0),
  ('perm_case_update', 'discipline.case.update', 'Update Cases', 'Modify any case', 'cases', 0),
  ('perm_case_update_own', 'discipline.case.update_own', 'Update Own Cases', 'Modify cases created by self', 'cases', 0),
  ('perm_case_assign', 'discipline.case.assign', 'Assign Cases', 'Assign cases to investigators', 'cases', 0),
  ('perm_case_close', 'discipline.case.close', 'Close Cases', 'Close disciplinary cases', 'cases', 0),
  ('perm_case_delete', 'discipline.case.delete', 'Delete Cases', 'Permanently delete cases', 'cases', 0),
  
  -- Witness permissions
  ('perm_witness_submit', 'discipline.witness.submit', 'Submit Witness Statements', 'Submit witness statements', 'witnesses', 0),
  ('perm_witness_read', 'discipline.witness.read', 'Read Witness Statements', 'View witness statements for own cases', 'witnesses', 0),
  ('perm_witness_read_all', 'discipline.witness.read_all', 'Read All Witness Statements', 'View all witness statements', 'witnesses', 0),
  ('perm_witness_update', 'discipline.witness.update', 'Update Witness Statements', 'Modify witness statements', 'witnesses', 0),
  ('perm_witness_delete', 'discipline.witness.delete', 'Delete Witness Statements', 'Remove witness statements', 'witnesses', 0),
  
  -- Character permissions
  ('perm_character_register', 'discipline.character.register', 'Register Characters', 'Register new characters', 'characters', 0),
  ('perm_character_read', 'discipline.character.read', 'Read Characters', 'View character profiles', 'characters', 0),
  ('perm_character_read_all', 'discipline.character.read_all', 'Read All Characters', 'View all character profiles', 'characters', 0),
  ('perm_character_update', 'discipline.character.update', 'Update Characters', 'Modify character profiles', 'characters', 0),
  ('perm_character_delete', 'discipline.character.delete', 'Delete Characters', 'Remove character profiles', 'characters', 0),
  
  -- Permission management
  ('perm_permission_grant', 'discipline.permission.grant', 'Grant Permissions', 'Grant permissions to characters', 'permissions', 0),
  ('perm_permission_revoke', 'discipline.permission.revoke', 'Revoke Permissions', 'Revoke permissions from characters', 'permissions', 0),
  ('perm_permission_view', 'discipline.permission.view', 'View Permissions', 'View character permissions', 'permissions', 0),
  
  -- Admin permissions
  ('perm_admin_provision', 'discipline.admin.provision', 'Admin Provisioning', 'Provision new administrators', 'admin', 0),
  ('perm_admin_config', 'discipline.admin.config', 'Admin Configuration', 'Modify system configuration', 'admin', 0),
  ('perm_admin_audit_read', 'discipline.admin.audit_read', 'Read Audit Log', 'View audit log entries', 'admin', 0),
  ('perm_admin_database', 'discipline.admin.database', 'Database Administration', 'Perform database operations', 'admin', 0);

-- Default role permissions
-- Student
INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES
  ('role_student', 'perm_case_create'),
  ('role_student', 'perm_case_read'),
  ('role_student', 'perm_witness_submit'),
  ('role_student', 'perm_character_register');

-- Prefect
INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES
  ('role_prefect', 'perm_case_create'),
  ('role_prefect', 'perm_case_read'),
  ('role_prefect', 'perm_case_read_all'),
  ('role_prefect', 'perm_case_update_own'),
  ('role_prefect', 'perm_case_assign'),
  ('role_prefect', 'perm_witness_submit'),
  ('role_prefect', 'perm_witness_read'),
  ('role_prefect', 'perm_witness_read_all'),
  ('role_prefect', 'perm_character_register'),
  ('role_prefect', 'perm_character_read'),
  ('role_prefect', 'perm_character_read_all');

-- Professor
INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES
  ('role_professor', 'perm_case_create'),
  ('role_professor', 'perm_case_read'),
  ('role_professor', 'perm_case_read_all'),
  ('role_professor', 'perm_case_update'),
  ('role_professor', 'perm_case_update_own'),
  ('role_professor', 'perm_case_assign'),
  ('role_professor', 'perm_case_close'),
  ('role_professor', 'perm_witness_submit'),
  ('role_professor', 'perm_witness_read'),
  ('role_professor', 'perm_witness_read_all'),
  ('role_professor', 'perm_witness_update'),
  ('role_professor', 'perm_character_register'),
  ('role_professor', 'perm_character_read'),
  ('role_professor', 'perm_character_read_all'),
  ('role_professor', 'perm_character_update'),
  ('role_professor', 'perm_permission_view');

-- Headmaster
INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES
  ('role_headmaster', 'perm_case_create'),
  ('role_headmaster', 'perm_case_read'),
  ('role_headmaster', 'perm_case_read_all'),
  ('role_headmaster', 'perm_case_update'),
  ('role_headmaster', 'perm_case_update_own'),
  ('role_headmaster', 'perm_case_assign'),
  ('role_headmaster', 'perm_case_close'),
  ('role_headmaster', 'perm_case_delete'),
  ('role_headmaster', 'perm_witness_submit'),
  ('role_headmaster', 'perm_witness_read'),
  ('role_headmaster', 'perm_witness_read_all'),
  ('role_headmaster', 'perm_witness_update'),
  ('role_headmaster', 'perm_witness_delete'),
  ('role_headmaster', 'perm_character_register'),
  ('role_headmaster', 'perm_character_read'),
  ('role_headmaster', 'perm_character_read_all'),
  ('role_headmaster', 'perm_character_update'),
  ('role_headmaster', 'perm_character_delete'),
  ('role_headmaster', 'perm_permission_grant'),
  ('role_headmaster', 'perm_permission_revoke'),
  ('role_headmaster', 'perm_permission_view'),
  ('role_headmaster', 'perm_admin_audit_read');

-- Administrator
INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES
  ('role_administrator', 'perm_case_create'),
  ('role_administrator', 'perm_case_read'),
  ('role_administrator', 'perm_case_read_all'),
  ('role_administrator', 'perm_case_update'),
  ('role_administrator', 'perm_case_update_own'),
  ('role_administrator', 'perm_case_assign'),
  ('role_administrator', 'perm_case_close'),
  ('role_administrator', 'perm_case_delete'),
  ('role_administrator', 'perm_witness_submit'),
  ('role_administrator', 'perm_witness_read'),
  ('role_administrator', 'perm_witness_read_all'),
  ('role_administrator', 'perm_witness_update'),
  ('role_administrator', 'perm_witness_delete'),
  ('role_administrator', 'perm_character_register'),
  ('role_administrator', 'perm_character_read'),
  ('role_administrator', 'perm_character_read_all'),
  ('role_administrator', 'perm_character_update'),
  ('role_administrator', 'perm_character_delete'),
  ('role_administrator', 'perm_permission_grant'),
  ('role_administrator', 'perm_permission_revoke'),
  ('role_administrator', 'perm_permission_view'),
  ('role_administrator', 'perm_admin_provision'),
  ('role_administrator', 'perm_admin_config'),
  ('role_administrator', 'perm_admin_audit_read'),
  ('role_administrator', 'perm_admin_database');

-- Default configuration
INSERT OR IGNORE INTO config (key, value, description, updated_at, updated_by) VALUES
  ('case_auto_assign', 'false', 'Automatically assign cases to available prefects/professors', 0, 'system'),
  ('case_notify_assigned', 'true', 'Notify assigned investigator when case is assigned', 0, 'system'),
  ('case_notify_updates', 'true', 'Notify relevant parties on case updates', 0, 'system'),
  ('witness_require_verification', 'true', 'Require verification for witness statements', 0, 'system'),
  ('audit_retention_days', '365', 'Number of days to retain audit logs', 0, 'system'),
  ('max_cases_per_page', '25', 'Default pagination size for case lists', 0, 'system'),
  ('character_name_format', '{first} {last}', 'Display format for character names', 0, 'system');

-- Initial schema version
INSERT OR IGNORE INTO schema_version (version, applied_at, description) VALUES (1, 0, 'Initial schema');