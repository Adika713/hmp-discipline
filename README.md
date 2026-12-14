# Hogwarts Disciplinary & Case Management System

A completely standalone ArcaneMP resource for managing disciplinary cases, witness statements, and character records at Hogwarts School of Witchcraft and Wizardry.

## Features

- **Zero External Dependencies** - No HMP Foundations, HMP Core, or any other roleplay framework required
- **Internal Identity System** - Character registration, profiles, and account linking
- **Complete RBAC** - Role-based access control with 5 default roles (Student, Prefect, Professor, Headmaster, Administrator)
- **Case Management** - Create, assign, track, and close disciplinary cases with evidence
- **Witness Statements** - Submit, verify, dispute, and manage witness testimonies
- **Audit Logging** - Comprehensive audit trail for all system actions
- **Admin Provisioning** - Secure one-time secret for initial administrator setup
- **SQLite Persistence** - File-based database with migrations, transactions, and backup
- **CEF Web UI** - Modern, responsive HTML/CSS/JS interface
- **Chat Commands** - Quick access via `/discipline` command

## Requirements

- ArcaneMP Server (v1.18.0+)
- Node.js 22+ (for building)
- Windows x64 or Linux x86-64

## Installation

### 1. Download the Resource

Place the `hmp-hogwarts-discipline` folder in your server's `resources/` directory:

```
resources/
└── hmp-hogwarts-discipline/
    ├── package.json
    ├── dist/
    ├── ui/
    ├── config/
    ├── migrations/
    └── docs/
```

### 2. Install Dependencies

```bash
cd resources/hmp-hogwarts-discipline
npm install
```

### 3. Build the Resource

```bash
npm run build
```

This compiles TypeScript to JavaScript in the `dist/` folder.

### 4. Configure (Optional)

Copy the default configuration and modify as needed:

```bash
cp config/default.json config/local.json
```

Edit `config/local.json` to customize:
- Database filename and settings
- UI theme and language
- Discord webhook integration
- External character framework integration

### 5. Create Admin Provisioning Secret

Before starting the server, generate a one-time admin provisioning secret:

```bash
node dist/server/commands/provisionAdmin.js 24 admin-secret.json
```

This creates a secret valid for 24 hours. Save the output securely!

Example output:
```
✅ Admin provisioning secret created successfully!

┌─────────────────────────────────────────────────────────────┐
│  PROVISIONING SECRET (save this securely!)                  │
├─────────────────────────────────────────────────────────────┤
│  HMP-DISC-A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6                 │
└─────────────────────────────────────────────────────────────┘

📋 Provision ID: a1b2c3d4-e5f6-7890-abcd-ef1234567890
⏰ Expires: 12/15/2026, 2:30:45 PM
⏳ Valid for: 24 hour(s)

📝 Usage Instructions:
   1. Start the ArcaneMP server with this resource loaded
   2. Join the server with the character you want to make admin
   3. Open the discipline UI (F6) or use chat command:
      /discipline provision <secret>
   4. The character will be granted the Administrator role

⚠️  IMPORTANT: This secret can only be used ONCE and expires
   after the specified time. Store it securely!
```

### 6. Start the Server

Add the resource to your `server.json` resources list or ensure it's in the `resources/` directory. Start your ArcaneMP server normally.

## Usage

### Opening the UI

- Press **F6** in-game to open the disciplinary system UI
- Or use chat command: `/discipline ui`

### Chat Commands

| Command | Description |
|---------|-------------|
| `/discipline ui` | Open the disciplinary UI |
| `/discipline cases list` | List recent cases |
| `/discipline provision create` | Create new admin provisioning secret |
| `/discipline provision <secret>` | Use provisioning secret to become admin |
| `/discipline help` | Show help |

### Administrator Provisioning

1. Join the server with the character you want to make an administrator
2. Open the UI (F6) or use chat: `/discipline provision YOUR_SECRET_HERE`
3. The character will receive the **Administrator** role with full permissions
4. The secret is consumed and cannot be reused

### Default Roles & Permissions

| Role | Hierarchy | Key Permissions |
|------|-----------|-----------------|
| **Student** | 1 | Create cases, view own cases, submit witnesses, register characters |
| **Prefect** | 2 | All student + view all cases, assign cases, view all witnesses |
| **Professor** | 3 | All prefect + update any case, close cases, manage witnesses |
| **Headmaster** | 4 | All professor + delete cases, manage permissions/roles |
| **Administrator** | 5 | All permissions including admin provisioning, config, database |

### Case Workflow

1. **Create** - Any character can create a case (`/discipline ui` → New Case)
2. **Assign** - Prefects+ can assign cases to investigators
3. **Investigate** - Add evidence, collect witness statements
4. **Hearing** - Schedule and conduct hearings
5. **Close** - Close with reason (warning, detention, expulsion, etc.)
6. **Appeal** - Cases can be appealed and reopened

### Witness Statements

- Any character can submit a witness statement for a case
- Statements start as **Pending**
- Professors+ can **Verify** statements
- Statements can be **Disputed** with reason
- Witnesses can **Retract** their own statements

## Configuration

### Database (`config/local.json`)

```json
{
  "database": {
    "filename": "hmp-hogwarts-discipline.db",
    "enableWAL": true,
    "busyTimeout": 5000,
    "migrationsTable": "schema_migrations"
  }
}
```

### UI Settings

```json
{
  "ui": {
    "enabled": true,
    "defaultPage": "dashboard",
    "theme": "system",
    "language": "en"
  }
}
```

### Optional Integrations

#### Discord Webhooks

```json
{
  "integrations": {
    "discord": {
      "enabled": true,
      "webhookUrl": "https://discord.com/api/webhooks/...",
      "events": ["case_created", "case_closed", "witness_added", "admin_provisioned"]
    }
  }
}
```

#### External Character Framework

```json
{
  "integrations": {
    "externalCharacter": {
      "enabled": true,
      "resourceName": "my-character-framework",
      "exportName": "getCharacter"
    }
  }
}
```

## Database

The resource uses **SQLite** via `better-sqlite3` for persistence:

- **File-based** - No external database server required
- **WAL Mode** - Better concurrency for multi-player servers
- **Migrations** - Schema versioning with automatic migration on startup
- **Transactions** - ACID compliance for critical operations
- **Backup** - Built-in backup command for disaster recovery
- **Indexes** - Optimized queries for cases, characters, and audit logs

### Schema Overview

```
characters          - Character profiles and identity
roles               - Role definitions (Student, Prefect, etc.)
permissions         - Individual permission definitions
role_permissions    - Role → Permission mappings
character_roles     - Character → Role assignments
character_permissions - Direct permission grants
cases               - Disciplinary cases
case_evidence       - Evidence attached to cases
witness_statements  - Witness testimonies
audit_log           - Comprehensive audit trail
admin_provisions    - One-time admin provisioning secrets
config              - Runtime configuration
schema_migrations   - Migration tracking
```

### Backup & Recovery

```bash
# Manual backup
sqlite3 hmp-hogwarts-discipline.db ".backup backup-$(date +%Y%m%d).db"

# Or use the built-in backup API
node -e "
const Database = require('better-sqlite3');
const db = new Database('hmp-hogwarts-discipline.db');
db.backup('backup.db');
console.log('Backup complete');
"
```

### Migration Management

```bash
# Check migration status
node dist/server/database/migrate.js --status

# Run pending migrations
node dist/server/database/migrate.js

# Rollback last migration
node dist/server/database/migrate.js --rollback 1

# Migrate to specific version
node dist/server/database/migrate.js --to 001
```

## Development

### Project Structure

```
hmp-hogwarts-discipline/
├── package.json              # Manifest and dependencies
├── tsconfig.json             # TypeScript configuration
├── jest.config.js            # Test configuration
├── config/
│   └── default.json          # Default configuration
├── migrations/
│   └── 001_initial_schema.sql # Database migrations
├── server/
│   ├── main.ts               # Server entry point
│   ├── database/
│   │   ├── index.ts          # Database manager
│   │   ├── repositories.ts   # Data repositories
│   │   ├── caseRepositories.ts # Case/witness/audit repos
│   │   └── migrate.js        # Migration runner
│   ├── config/
│   │   └── index.ts          # Configuration manager
│   ├── services/
│   │   └── index.ts          # Business logic services
│   └── commands/
│       └── provisionAdmin.js # Admin provisioning CLI
├── client/
│   └── main.ts               # Client entry point
├── shared/
│   ├── constants.ts          # Shared constants
│   ├── types.ts              # TypeScript types
│   └── utils.ts              # Utility functions
├── ui/
│   └── index.html            # CEF web interface
├── tests/
│   ├── setup.js              # Test setup
│   ├── database.test.js      # Database tests
│   └── verify-standalone.js  # Standalone verification
└── docs/
    └── ...                   # Additional documentation
```

### Building

```bash
# Development build with watch
npm run dev

# Production build
npm run build
```

### Testing

```bash
# Run unit tests
npm test

# Run standalone verification (requires built resource)
node tests/verify-standalone.js
```

### Adding Migrations

1. Create new SQL file in `migrations/` with next version number (e.g., `002_add_new_table.sql`)
2. Write migration SQL (use `IF NOT EXISTS` for safety)
3. Test with `node dist/server/database/migrate.js`
4. Commit both migration and any code changes

## Troubleshooting

### Resource Won't Load

1. Check `logs/hogwarts-mp.log` for errors
2. Ensure `dist/` folder exists (run `npm run build`)
3. Verify `package.json` has correct `arcanemp` section
4. Check ArcaneMP version compatibility (requires 1.18.0+)

### Database Errors

1. Ensure write permissions in server directory
2. Check disk space
3. Verify SQLite file isn't corrupted: `sqlite3 hmp-hogwarts-discipline.db "PRAGMA integrity_check"`
4. Try deleting database file to reset (will lose all data)

### UI Not Opening

1. Press F6 or use `/discipline ui`
2. Check browser console in CEF (F12 in-game)
3. Verify `ui/index.html` is in `files` in package.json
4. Ensure client scripts are built

### Permission Denied

1. Verify character has correct role assigned
2. Check audit log for `unauthorized_access` entries
3. Use admin character to grant permissions: `/discipline ui` → Permissions
4. Direct permission grants override role permissions

### Admin Provisioning Not Working

1. Ensure secret hasn't expired (24h default)
2. Verify secret is entered exactly (case-sensitive)
3. Check character exists in system
4. Look at audit log for `admin_provisioned` or `unauthorized_access`

## Security

- **No default admin password** - Must use provisioning secret
- **Secrets hashed with SHA-256** - Never stored in plaintext
- **Server-side authorization** - All checks on server, never trust client
- **Provisioning secrets single-use** - Consumed after use
- **Provisioning secrets time-limited** - Expire after configurable period
- **Audit logging** - All sensitive actions logged
- **Input validation** - All user input sanitized and validated

## License

MIT License - See LICENSE file for details.

## Support

- ArcaneMP Discord: #hogwarts-mp channel
- GitHub Issues: Report bugs and feature requests
- Documentation: Check `docs/` folder for additional guides

---

**Built for ArcaneMP** - A standalone resource for Hogwarts Legacy multiplayer servers.