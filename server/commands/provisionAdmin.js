#!/usr/bin/env node
/**
 * Admin Provisioning Script
 * Creates a one-time admin provisioning secret for initial setup
 * Usage: node provisionAdmin.js [hours] [output-file]
 */

const Database = require('better-sqlite3');
const { join } = require('path');
const { existsSync, mkdirSync, writeFileSync } = require('fs');

const DB_PATH = join(process.cwd(), 'hmp-hogwarts-discipline.db');
const MIGRATIONS_PATH = join(process.cwd(), 'migrations');

function generateSecret() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let secret = '';
  for (let i = 0; i < 32; i++) {
    secret += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `HMP-DISC-${secret}`;
}

function hashSecret(secret) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function initializeDatabase() {
  if (!existsSync(DB_PATH)) {
    console.log('Database not found, running migrations...');
    runMigrations();
  }
  
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

function runMigrations() {
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `);

  const appliedMigrations = db.prepare('SELECT id FROM schema_migrations').all().map(m => m.id);
  const fs = require('fs');
  
  if (!existsSync(MIGRATIONS_PATH)) {
    console.error('Migrations directory not found:', MIGRATIONS_PATH);
    process.exit(1);
  }

  const files = fs.readdirSync(MIGRATIONS_PATH)
    .filter(f => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const id = file.replace('.sql', '');
    if (!appliedMigrations.includes(id)) {
      console.log(`Applying migration: ${file}`);
      const sql = fs.readFileSync(join(MIGRATIONS_PATH, file), 'utf-8');
      const transaction = db.transaction(() => {
        db.exec(sql);
        db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)')
          .run(id, file, Date.now());
      });
      try {
        transaction();
      } catch (error) {
        console.error(`Failed to apply migration ${file}:`, error);
        process.exit(1);
      }
    }
  }
  db.close();
}

function createProvision(hours = 24) {
  const db = initializeDatabase();
  const secret = generateSecret();
  const secretHash = hashSecret(secret);
  const id = require('crypto').randomUUID();
  const expiresAt = Date.now() + (hours * 60 * 60 * 1000);

  const stmt = db.prepare(`
    INSERT INTO admin_provisions (id, secret_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `);
  
  stmt.run(id, secretHash, Date.now(), expiresAt);
  db.close();

  return { id, secret, expiresAt };
}

function main() {
  const args = process.argv.slice(2);
  const hours = parseInt(args[0]) || 24;
  const outputFile = args[1];

  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║     Hogwarts Disciplinary System - Admin Provisioning       ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');
  console.log('');

  try {
    const provision = createProvision(hours);
    
    console.log('✅ Admin provisioning secret created successfully!');
    console.log('');
    console.log('┌─────────────────────────────────────────────────────────────┐');
    console.log('│  PROVISIONING SECRET (save this securely!)                  │');
    console.log('├─────────────────────────────────────────────────────────────┤');
    console.log(`│  ${provision.secret.padEnd(55)} │`);
    console.log('└─────────────────────────────────────────────────────────────┘');
    console.log('');
    console.log(`📋 Provision ID: ${provision.id}`);
    console.log(`⏰ Expires: ${new Date(provision.expiresAt).toLocaleString()}`);
    console.log(`⏳ Valid for: ${hours} hour(s)`);
    console.log('');
    console.log('📝 Usage Instructions:');
    console.log('   1. Start the ArcaneMP server with this resource loaded');
    console.log('   2. Join the server with the character you want to make admin');
    console.log('   3. Open the discipline UI (F6) or use chat command:');
    console.log('      /discipline provision <secret>');
    console.log('   4. The character will be granted the Administrator role');
    console.log('');
    console.log('⚠️  IMPORTANT: This secret can only be used ONCE and expires');
    console.log('   after the specified time. Store it securely!');

    if (outputFile) {
      const output = {
        provisionId: provision.id,
        secret: provision.secret,
        expiresAt: provision.expiresAt,
        createdAt: Date.now(),
        hoursValid: hours
      };
      writeFileSync(outputFile, JSON.stringify(output, null, 2));
      console.log(`\n💾 Secret saved to: ${outputFile}`);
    }

  } catch (error) {
    console.error('❌ Failed to create provisioning secret:', error.message);
    process.exit(1);
  }
}

main();