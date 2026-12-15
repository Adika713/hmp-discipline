# Hogwarts Disciplinary & Case Management System

A completely standalone ArcaneMP resource for managing disciplinary cases, witness statements, and character records at Hogwarts School of Witchcraft and Wizardry.

## Telepítés / Install (3 lépés / 3 steps)

1. **Letöltés / Download:** Töltsd le a legutóbbi release zip-et a [Releases](https://github.com/Adika713/hmp-discipline/releases) oldalról, és csomagold ki a szerver `resources/` mappájába. / Download the latest release zip from the Releases page and extract it into your server's `resources/` folder (keep the folder name `hmp-hogwarts-discipline`).
2. **(Opcionális / Optional)** Ha szeretnél explicit admint, írd be a `config/default.json`-ba: `"serverAdmins": ["<your-nickname-or-id>"]`. / Optionally add explicit admins in `config/default.json`: `"serverAdmins": ["<your-nickname-or-id>"]`.
3. **Indítás / Restart:** Indítsd újra a szervert. Az academy-ui / admins.json / acl.xml stb. szerinti meglévő adminjaid és ownereid automatikusan hozzáférnek. / Restart the server. Existing admins/owners (from academy-ui, admins.json, acl.xml, etc.) automatically get access.

Semmi más: nincs build, nincs `npm install`, nincs config-kotrás az alapműködéshez. / Nothing else: no build step, no `npm install`, no config editing needed for normal use. The database is auto-created at `data/hmp-hogwarts-discipline.db` inside the resource.

### Ha nem működik / If it doesn't work

- Nézd meg a szerverlogot: keresd a `[hmp-hogwarts-discipline]` sorokat — különösen a `Database file: …` és az `Admin auto-detection: …` sorokat. / Check the server log for `[hmp-hogwarts-discipline]` lines — especially `Database file: …` and `Admin auto-detection: …`.
- Ha senki nem admin: a detekció fail-closed (forrás nélkül senki sem admin). Add hozzá magad: `"serverAdmins": ["<your-nickname-or-id>"]` a `config/default.json`-ban, majd restart. / If nobody is admin: detection is fail-closed (no source = no admin). Add yourself via `serverAdmins` in `config/default.json` and restart.
- Részletes hibakeresés: `docs/TROUBLESHOOTING.md`, beállítások: `docs/CONFIGURATION.md`. / Details: `docs/TROUBLESHOOTING.md`; configuration: `docs/CONFIGURATION.md`.

## Features

- **Zero External Dependencies** - No HMP Foundations, HMP Core, or any other roleplay framework required
- **Internal Identity System** - Character registration, profiles, and account linking
- **Complete RBAC** - Role-based access control with 5 default roles (Student, Prefect, Professor, Headmaster, Administrator)
- **Case Management** - Create, assign, track, and close disciplinary cases with evidence
- **Advanced Case Filters** - Free-text/participant search, exact severity, status/type/assignee, date range, and whitelist sorting
- **Dashboard Insights** - Pending decisions (open + under review, oldest first), recently updated cases, and per-status counts
- **Case Timeline** - Chronological history derived from the audit trail (creation, status changes, assignment, witnesses, closure)
- **Repeat-Offender Dossier** - Per-character case aggregates with a repeat-offender flag (≥3 cases in 30 days or ≥5 total)
- **Settings Page** - Sidebar tab with client-side language (HU/EN, persisted per client) and broadcast-toast preferences, own-character info, version/admin badge
- **Role Management** - Permissions page + `/discipline role` chat commands to grant/revoke the internal roles (student, prefect, professor, headmaster, administrator) by character name or ID, with permission gates, last-administrator protection, and audit logging; plus configurable admin keywords, external-rank mapping, and optional custom roles (below)
- **Witness Statements** - Submit, verify, dispute, and manage witness testimonies
- **Audit Logging** - Comprehensive audit trail for all system actions
- **Admin Provisioning** - Secure one-time secret for initial administrator setup
- **SQLite Persistence** - File-based database with migrations, transactions, and backup
- **CEF Web UI** - Modern, responsive HTML/CSS/JS interface
- **Chat Commands** - Quick access via `/discipline` command

## Requirements

- ArcaneMP Server (v1.18.0+)
- Node.js 22+ (only needed for development builds; not required to run)
- Windows x64 or Linux x86-64

## Installation

Plug-and-play: no build step, no dependencies to install, no setup commands.
The shipped JavaScript is generated from the TypeScript sources and committed,
so the resource runs exactly as copied.

Canonical resource (folder) name: `hmp-hogwarts-discipline` — keep the folder
named exactly that inside `resources/`.

### 1. Copy the resource

Copy the `hmp-hogwarts-discipline` folder into your server's `resources/`
directory:

```
resources/
└── hmp-hogwarts-discipline/
    ├── package.json        (manifest: client/server scripts + shipped files)
    ├── client/main.js      (runtime, generated)
    ├── server/main.js      (runtime, generated)
    ├── shared/             (runtime helpers, locales, constants)
    ├── ui/index.html       (CEF user interface)
    ├── vendor/sql.js/      (vendored SQLite WASM - no npm install needed)
    ├── config/default.json (the ONE config file - see below)
    └── migrations/         (applied automatically on first start)
```

Resources placed in `resources/` load automatically on server start
(no `server.json` entry needed).

### 2. Zero-config (recommended)

Nothing to edit. Drop the folder in, start the server:

- the database is auto-created under `data/hmp-hogwarts-discipline.db`
  inside the resource (explicit/discovered locations still win — see
  *Database location* in `docs/CONFIGURATION.md`) and migrated automatically;
- server admins/owners are **auto-detected read-only** from the ecosystem
  when possible (native player flags if exposed, the sibling `academy-ui`
  role files, other admin/permission/role/staff-style resources' JSON, and
  server-root `admins.json`/`owners.json` explicit keys) and **unioned**
  with the config lists below. Discovery is fail-closed: with no config and
  no discovered source, **no one** is auto-admin.

### 3. (Optional) Edit the one config file

Edit `config/default.json` — safe, neutral defaults are pre-filled (empty
admin lists, no personal names, no absolute paths):

- `"locale": "hu"` — UI and server messages in Hungarian (default) or `"en"`
- `"serverAdmins": []` — add yourself with one line, e.g.
  `"serverAdmins": ["<your-nickname>"]` (nicknames / serverIds / accountIds
  with full access)
- `"serverAdminGroups": []` — player group names treated as admins/owners
- `"characterProvider": "auto"` — mirror character identity from `academy-characters`/`hmp_characters` when installed, else standalone (see *External Character Provider* under Configuration)
- `"database": { "filename": "data/hmp-hogwarts-discipline.db" }` — relative
  to the resource root; migrations run automatically on first start
- `"ui": { "requestTimeoutMs": 30000 }`, `"broadcast": { "enabled": true }`

### 4. Start the server

Start ArcaneMP normally. On first start the database is created and migrated
automatically. There is nothing else to run.

### 5. Join and press F7

Join the game and press **F7** (or type `/discipline ui`) — done. Your
character is linked automatically on first use.

**Who has full access?** Server admins/owners get full access automatically
(no secret, no role needed): anyone listed in `serverAdmins` /
`serverAdminGroups`, holders of native admin flags/groups if the runtime
exposes them, and admins auto-detected read-only from ecosystem files
(`academy-ui` shared role files and other admin-style resources; see
*Admin/owner auto-detection* in `docs/CONFIGURATION.md`). A fresh install
grants admin to **no one** unless a discovered source or the config names
them — config remains the reliable fallback. Everyone else uses the built-in
student role by default; internal roles/permissions can be granted later
(e.g. one-time provisioning secret via `/discipline provision create`, which
only server admins or existing `discipline.admin.provision` holders may run).

## Usage

### Opening the UI

- Press **F7** in-game to open the disciplinary system UI
- Or use chat command: `/discipline ui`

### Chat Commands

| Command | Description |
|---------|-------------|
| `/discipline ui` | Open the disciplinary UI |
| `/discipline cases list` | List recent cases |
| `/discipline provision create` | Create new admin provisioning secret |
| `/discipline provision <secret>` | Use provisioning secret to become admin |
| `/discipline role list <character>` | Show a character's roles (`discipline.permission.view` or server admin) |
| `/discipline role add <character> <role> [reason...]` | Grant a role (`discipline.permission.grant` or server admin) |
| `/discipline role remove <character> <role> [reason...]` | Revoke a role (`discipline.permission.revoke` or server admin) |
| `/discipline help` | Show help |

### Administrator Provisioning

1. Join the server with the character you want to make an administrator
2. Open the UI (F7) or use chat: `/discipline provision YOUR_SECRET_HERE`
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

### Role Management (Permissions Page & Chat)

Internal roles can be granted without making anyone a full server
administrator (server admins/owners always bypass the checks below):

- **UI:** F7 → **Permissions** (sidebar, Adminisztráció group; visible only to
  server admins/owners or holders of `discipline.permission.view`). Search a
  character by name or ID, then Assign/Revoke each of the five roles with an
  optional reason. Revoking `administrator` asks for confirmation.
- **Chat:** `/discipline role list|add|remove <character> <role> [reason...]`
  (character by ID or full name; role is one of `student`, `prefect`,
  `professor`, `headmaster`, `administrator`).
- **Gates:** view = `discipline.permission.view` (held by professor+),
  grant = `discipline.permission.grant`, revoke = `discipline.permission.revoke`
  (held by headmaster+). By default only headmasters/administrators can grant
  or revoke; a non-admin holder of the grant/revoke permission may do so by
  design (including for themselves).
- **Safety:** granting an already-held role is a no-op success; the last
  remaining `administrator` cannot be revoked ("Cannot remove the last
  administrator"). Every change is written to the audit log
  (`role_assigned` / `role_revoked` with actor, target, role, and reason).

So to make a professor without full admin rights: an existing headmaster or
administrator assigns the `professor` role (UI or chat) — no `serverAdmins`
entry or provisioning secret needed.

#### Configurable admin keywords, rank mapping & custom roles (all optional, defaults unchanged)

All three are configured in `config/default.json` and are **off/empty by
default** (behavior identical to before):

- **`adminRoleKeywords`** — role words treated as admin/owner during
  ecosystem auto-detection (case-insensitive). The default list is the exact
  previously hardcoded set (`admin`, `owner`, `root`, `founder`, `head`,
  `staff`, `igazgató`, `tulaj`, …). Add your server's own rank words, e.g.
  `"auror"`, `"miniszter"`, `"igazgato"`, `"direktor"`, `"fonok"` — anyone
  whose external role file records them as e.g. `auror` is then detected as
  admin/owner. An empty list disables word-based detection (discovery stays
  fail-closed; explicit admin lists + `serverAdmins` still work).
- **`roleMapping` + `roleMappingAutoAssign`** — map external staff ranks to
  discipline roles automatically. Set `"roleMappingAutoAssign": true` and,
  e.g. `"roleMapping": { "teacher": "professor", "oktato": "professor",
  "director": "headmaster", "moderator": "prefect", "admin":
  "administrator" }` (keys case-insensitive; values are discipline role ids,
  built-in or custom). On connect, the player's external roles are read from
  the same discovery sources (academy-ui `permissions.json`/`roles.json`,
  admin/role resource files, server-root admin-data files, runtime player
  groups) and mapped roles are **additively** assigned — never removed, never
  downgraded, manual grants untouched, and `serverAdmins` is never used as a
  mapping source.
- **`customRoles`** — add your own discipline role, e.g.
  `"customRoles": [{ "id": "auror", "labels": { "hu": "Auror", "en": "Auror" },
  "permissions": ["discipline.case.read_all", "discipline.witness.read_all"] }]`.
  Ids must not collide with the built-ins (`student`, `prefect`, `professor`,
  `headmaster`, `administrator`) — built-in ids cannot be redefined or have
  their permissions changed via config. Permission strings must already exist
  (unknown ones are skipped with a startup warning). Custom roles then appear
  in `roles:list`, the Permissions page (localized labels from `labels`, id
  fallback), and `/discipline role add|remove`, and their permissions count
  toward effective permissions. They never count as `administrator` for
  last-administrator protection. See `docs/CONFIGURATION.md` (Role Management)
  for details.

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

### Database (`config/default.json`)

```json
{
  "database": {
    "filename": "data/hmp-hogwarts-discipline.db",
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
      "webhookUrl": "https://discord.com/api/webhooks/YOUR_WEBHOOK_ID/YOUR_WEBHOOK_TOKEN",
      "events": ["case_created", "case_closed", "witness_added", "admin_provisioned"]
    }
  }
}
```

#### External Character Provider (`characterProvider`)

Character identity can be mirrored from an external character resource
instead of discipline-local rows. One top-level setting in
`config/default.json` controls it:

```json
{
  "characterProvider": "auto"
}
```

| Value | Behaviour |
|-------|-----------|
| `auto` (default) | Known adapters if installed (`academy_characters`, then `hmp_characters`, then any discovered `*character*` resource), then the configured `generic` provider, then fallback identities. |
| `academy_characters` | Force the `academy-characters` resource (JSON-per-account files in its `server/data/` folder). |
| `hmp_characters` | Force an `hmp_characters` resource using the same JSON-per-account layout. |
| `generic` | Force the config-driven generic provider (below) — works with **any** custom character script. |
| `standalone` | Always use discipline-local characters (auto-created on first link). |

When a provider is active, discipline mirrors the provider's
name/house/year into its own `characters` table (keyed by provider +
external id). Mirroring is an idempotent upsert across all identity keys
(external id, server id, account id, legacy placeholder name): repeated
mirrors never duplicate rows or hit unique constraints, split rows are
consolidated preserving id/roles/case history, and players whose
provider character does not exist (yet) link via a **fallback identity**
built from their own identifiers (display name/nickname) — linking never
fails, and a later provider match upgrades the fallback row in place.
Case/witness subjects and assignees also resolve by provider-side ids
and by provider-only names (mirrored on demand).

**Plugging in any custom character script (config only)** — set
`characterProviderConfig` and match by whatever identity fields your
players carry (`steamId`, `discordId`, `license`, `serverId`,
`nickname`, …; order via `characterProviderIdentifiers`). External
sources are read-only; discipline never writes to them:

```json
{
  "characterProvider": "generic",
  "characterProviderConfig": {
    "sourceType": "sqlite",
    "dbPath": "data/characters.db",
    "table": "characters",
    "idColumns": ["steam", "discord", "id"],
    "firstNameColumn": "first_name",
    "lastNameColumn": "last_name",
    "houseColumn": "house",
    "yearColumn": "year",
    "resultIdColumn": "id"
  }
}
```

JSON sources work the same way: `"sourceType": "json_file"` with `path`
+ `idField`/`firstNameField`/`lastNameField` (or `fullNameField`),
`houseField`, `yearField`; or `"json_dir"` for one JSON file per
character. (`"resource_export"` is unsupported in this ArcaneMP build —
no verified cross-resource export call pattern exists — use sqlite/JSON.)

Start order is not critical: detection is repeated per action, a sync
runs at resource start, and the academy provider's
`academy:player:entered` / `academy:character:created` /
`academy:character:edited` / `academy:alt:switch` /
`academy:sorting:finalize` events refresh mirrors live. Having the
provider resource installed before discipline start is still recommended
so the boot-time sync mirrors everyone immediately. With no provider at
all, discipline simply uses fallback/standalone identities — it always
links the player.

## Database

The resource uses **SQLite** via sql.js (WASM, no native build) for persistence:

- **File-based** - No external database server required
- **Migrations** - Single initial migration, applied automatically on startup (tracked in `schema_migrations`, safe for existing databases)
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

Stop the server gracefully (the in-memory database is written back on
shutdown), then copy the .db file. To restore, replace the file while the
server is stopped and start it again.

### Migration Management

Migrations run automatically on startup; applied migrations are recorded in
schema_migrations and never re-run. There is no migration CLI to run by hand.

## Development

### Project Structure

TypeScript sources are the single source of truth. The runtime JavaScript
loaded by the manifest lives next to the sources (`client/main.js`,
`server/**/*.js`, `shared/*.js`) and is generated — never hand-edit it;
run `npm run build` after changing TypeScript.

```
client/main.ts        CEF view, F7 toggle, UI action bridge
server/main.ts        dispatcher, chat commands, broadcasts, admin bypass
server/services/      character/case/witness/audit/permission services
server/database/      sql.js database + repositories
server/config/        config loading (defaults <- config/default.json <- DB)
shared/types.ts       shared types
shared/constants.ts   permissions, roles, limits
shared/utils.ts       helpers (incl. server-admin detection)
shared/locales.ts     Hungarian/English dictionaries (hu default)
ui/index.html         single-file CEF UI (Hungarian embedded, English via server)
migrations/           SQL migrations, applied automatically
config/default.json   the one user config file
scripts/copy-runtime.js  copies tsc output to the runtime locations
```

### Building

Runtime files ship ready to run — no build needed for installation.
For development only:

```bash
npm install        # dev dependencies (typescript, sql.js types)
npm run typecheck  # tsc --noEmit
npm run build      # compile TS and copy JS into the runtime locations
```

### Testing

No bundled test runner. Verification is done with Node harnesses against
the compiled services (temp databases) plus in-game checks on a test server:
typecheck + `node --check` on all runtime JS, subject-resolution / admin /
locale / pagination harnesses, then join the test server and exercise the UI.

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