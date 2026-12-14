#!/usr/bin/env node
/**
 * Database Migration Runner
 * Runs all pending migrations for the Hogwarts Disciplinary System
 * Usage: node migrate.js [--rollback N] [--status]
 */

const Database = require('better-sqlite3');
const { join, dirname } = require('path');
const { existsSync, readFileSync, readdirSync } = require('fs');

const DB_PATH = join(process.cwd(), 'hmp-hogwarts-discipline.db');
const MIGRATIONS_PATH = join(process.cwd(), 'migrations');

function connect() {
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

function ensureMigrationsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `);
}

function getAppliedMigrations(db) {
  return db.prepare('SELECT id, name, applied_at FROM schema_migrations ORDER BY applied_at').all();
}

function getMigrationFiles() {
  if (!existsSync(MIGRATIONS_PATH)) {
    return [];
  }
  return readdirSync(MIGRATIONS_PATH)
    .filter(f => f.endsWith('.sql'))
    .sort();
}

function getMigrationStatus(db) {
  const applied = new Map(getAppliedMigrations(db).map(m => [m.id, m]));
  const files = getMigrationFiles();
  
  return files.map(file => {
    const id = file.replace('.sql', '');
    const appliedMigration = applied.get(id);
    return {
      id,
      name: file,
      applied: !!appliedMigration,
      appliedAt: appliedMigration?.applied_at
    };
  });
}

function runMigrations(db, targetVersion = null) {
  const applied = new Set(getAppliedMigrations(db).map(m => m.id));
  const files = getMigrationFiles();
  const pending = files.filter(f => !applied.has(f.replace('.sql', '')));
  
  if (targetVersion) {
    const targetIndex = files.findIndex(f => f.replace('.sql', '') === targetVersion);
    if (targetIndex === -1) {
      throw new Error(`Migration ${targetVersion} not found`);
    }
    pending.splice(targetIndex + 1);
  }

  if (pending.length === 0) {
    console.log('No pending migrations');
    return 0;
  }

  console.log(`Running ${pending.length} migration(s)...`);
  
  for (const file of pending) {
    const id = file.replace('.sql', '');
    console.log(`  Applying: ${file}`);
    
    const sql = readFileSync(join(MIGRATIONS_PATH, file), 'utf-8');
    
    const transaction = db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)')
        .run(id, file, Date.now());
    });
    
    try {
      transaction();
      console.log(`  ✓ Applied: ${file}`);
    } catch (error) {
      console.error(`  ✗ Failed: ${file}`);
      throw error;
    }
  }
  
  console.log('All migrations applied successfully');
  return pending.length;
}

function rollbackMigrations(db, steps = 1) {
  const applied = getAppliedMigrations(db);
  
  if (applied.length === 0) {
    console.log('No migrations to rollback');
    return 0;
  }
  
  const toRollback = applied.slice(-steps).reverse();
  
  console.log(`Rolling back ${toRollback.length} migration(s)...`);
  
  for (const migration of toRollback) {
    console.log(`  Rolling back: ${migration.name}`);
    db.prepare('DELETE FROM schema_migrations WHERE id = ?').run(migration.id);
    console.log(`  ✓ Rolled back: ${migration.name}`);
  }
  
  console.log('Rollback complete');
  return toRollback.length;
}

function showStatus(db) {
  const status = getMigrationStatus(db);
  const appliedCount = status.filter(s => s.applied).length;
  const totalCount = status.length;
  
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║           Hogwarts Disciplinary System - Migrations          ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');
  console.log(`Database: ${DB_PATH}`);
  console.log(`Migrations: ${appliedCount}/${totalCount} applied`);
  console.log('');
  
  if (status.length === 0) {
    console.log('No migration files found');
    return;
  }
  
  for (const migration of status) {
    const statusIcon = migration.applied ? '✓' : '○';
    const appliedInfo = migration.applied ? ` (applied: ${new Date(migration.appliedAt).toLocaleString()})` : '';
    console.log(`  ${statusIcon} ${migration.name}${appliedInfo}`);
  }
}

function main() {
  const args = process.argv.slice(2);
  
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node migrate.js [options]');
    console.log('');
    console.log('Options:');
    console.log('  --status          Show migration status');
    console.log('  --rollback N      Rollback N migrations (default: 1)');
    console.log('  --to VERSION      Migrate to specific version');
    console.log('  --help, -h        Show this help');
    console.log('');
    console.log('Examples:');
    console.log('  node migrate.js              # Run all pending migrations');
    console.log('  node migrate.js --status     # Show migration status');
    console.log('  node migrate.js --rollback 2 # Rollback 2 migrations');
    console.log('  node migrate.js --to 001     # Migrate to version 001');
    process.exit(0);
  }

  const db = connect();
  ensureMigrationsTable(db);
  
  try {
    if (args.includes('--status')) {
      showStatus(db);
    } else if (args.includes('--rollback')) {
      const idx = args.indexOf('--rollback');
      const steps = parseInt(args[idx + 1]) || 1;
      rollbackMigrations(db, steps);
    } else if (args.includes('--to')) {
      const idx = args.indexOf('--to');
      const version = args[idx + 1];
      runMigrations(db, version);
    } else {
      runMigrations(db);
    }
  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  } finally {
    db.close();
  }
}

main();