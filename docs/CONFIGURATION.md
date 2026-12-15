# Configuration Guide

## Overview

The Hogwarts Disciplinary System uses a layered configuration system — there is
exactly ONE file for server owners to edit:

1. **Built-in defaults** (`getDefaultConfig()` in `shared/utils.ts`)
2. **`config/default.json`** — the single plug-and-play config file shipped with
   safe defaults; edit this one file (no other file needed)
3. **Database configuration** — runtime rows that override the file (future admin UI)

Precedence: defaults < `config/default.json` < database rows.

## Configuration Files

### Default Configuration (`config/default.json`)

```json
{
  "database": {
    "filename": "data/hmp-hogwarts-discipline.db",
    "enableWAL": true,
    "busyTimeout": 5000,
    "migrationsTable": "schema_migrations"
  },
  "server": {
    "port": 27015,
    "host": "0.0.0.0",
    "resourceName": "hmp-hogwarts-discipline"
  },
  "locale": "hu",
  "serverAdmins": [],
  "serverAdminGroups": [],
  "adminRoleKeywords": ["admin", "administrator", "administrators", "owner", "owners", "root", "superadmin", "headadmin", "server-admin", "serveradmin", "founder", "founders", "head", "staff", "igazgató", "tulajdonos", "tulaj"],
  "roleMapping": {},
  "roleMappingAutoAssign": false,
  "customRoles": [],
  "ui": {
    "enabled": true,
    "defaultPage": "dashboard",
    "theme": "system",
    "language": "hu",
    "requestTimeoutMs": 30000
  },
  "integrations": {
    "discord": {
      "enabled": false,
      "webhookUrl": "",
      "events": [
        "case_created",
        "case_closed",
        "witness_added",
        "admin_provisioned"
      ]
    },
    "externalCharacter": {
      "enabled": false,
      "resourceName": "",
      "exportName": ""
    }
  },
  "adminBootstrapSecret": "",
  "logLevel": "info"
}
```

### Editing the config

There is no second config file: edit config/default.json directly and restart the resource/server. Only include the keys you want to change - omitted keys keep their built-in defaults.

## Locale & Server Admins

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `locale` | string | `hu` | UI and server message language: `hu` (Hungarian, default) or `en` (English). Invalid values fall back to `hu`. Top-level `locale` wins over `ui.language`. The server sends the active dictionary to the CEF UI via `characters:me`; the page also embeds the Hungarian dictionary as its built-in default. |
| `serverAdmins` | string[] | `[]` | Identifiers whose holder gets full access automatically (bypasses every internal permission check; no discipline role needed). Accepted forms, matched case-insensitively: player `serverId`, `accountId`, nickname, or name. |
| `serverAdminGroups` | string[] | `[]` | Player group/role names that count as server admins/owners (matched case-insensitively against any group-shaped player fields). |
| `adminRoleKeywords` | string[] | default list below | Role words treated as admin/owner during ecosystem auto-detection (nickname→role files such as academy-ui `permissions.json`/`roles.json` and discovered admin/role resource files), matched case-insensitively. The default is the exact previously hardcoded list: `admin`, `administrator`, `administrators`, `owner`, `owners`, `root`, `superadmin`, `headadmin`, `server-admin`, `serveradmin`, `founder`, `founders`, `head`, `staff`, `igazgató`, `tulajdonos`, `tulaj`. Add your own words (e.g. `auror`, `miniszter`, `igazgato`, `direktor`, `fonok`) and anyone recorded with that external role is detected as admin/owner. The list replaces the defaults when set; an explicit empty list disables word-based detection (discovery stays fail-closed; explicit admin-list files and `serverAdmins` still work). |
| `roleMapping` | object | `{}` | External role/group name (case-insensitive key) → discipline role id (built-in or custom). Only applied when `roleMappingAutoAssign` is `true`. See *Role Management* below. |
| `roleMappingAutoAssign` | boolean | `false` | When `true` and `roleMapping` is non-empty, mapped external roles are assigned additively on connect (never removes/downgrades; manual grants untouched). |
| `customRoles` | array | `[]` | Optional config-defined discipline roles. See *Role Management* below. Built-in ids cannot be redefined. |

Native runtime admin signals (e.g. `isAdmin`/`isOwner` fields or `admin`
groups) are honored defensively if the server build exposes them. This build's
player type exposes no native admin/group API, so `serverAdmins` /
`serverAdminGroups` are the reliable mechanism. If the sibling `academy-ui`
resource's shared role files (`data/permissions.json` / `data/roles.json`)
exist, nicknames recorded there as admin are also honored (optional; absence
is fine — the resource is fully standalone without it).

### Admin/owner auto-detection (fail-closed)

At startup the resource additionally performs a **read-only** scan for
admin/owner identifiers in the surrounding ecosystem and unions any findings
with `serverAdmins`/`serverAdminGroups` (explicit config always still works):

1. Native player signals (`isAdmin`/`isOwner`/`admin`/`owner` fields, admin
   group names) if the runtime exposes them.
2. Config `serverAdmins` identifiers and `serverAdminGroups`.
3. Discovered files: `academy-ui/data/permissions.json` and
   `academy-ui/data/roles.json` (nickname → admin/owner role entries), plus
   any sibling resource whose folder name contains `admin`, `perm`, `role`,
   `owner`, or `staff` — probed (read-only, size-capped) for
   `data/{permissions,roles,admins,owners,staff}.json`, `admins.json`,
   `owners.json`, `admin.json`, `config.json`, `config/{admins,owners,permissions}.json`
   (list forms and nickname→role map forms; only identifier-looking values
   are accepted).
4. Server-root files `admins.json`, `owners.json`, `server.json`,
   `config.json` — only explicit `admins`/`owners`/`admin`/`owner` keys are
   honored there.

**Fail-closed:** if no source yields identifiers, **no one** is auto-admin on
a fresh install. Discovery never writes to external files and logs only
source file names and entry counts (never player identifiers) once at
startup. There is no reliable "owner" concept in this runtime: if no
discovered source names an owner, add yourself with the one-line config
entry below (or use a one-time provisioning secret, see README).

### Add yourself as admin

```json
{
  "serverAdmins": ["<your-nickname>"]
}
```

Accepted identifier forms are matched case-insensitively: nickname,
`serverId`, or `accountId`. Restart the resource/server to apply.

Only server admins/owners or holders of the internal
`discipline.admin.provision` permission may run `/discipline provision create`.

## Database Configuration

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `filename` | string | `data/hmp-hogwarts-discipline.db` | Database file path. Resolution order is documented under *File Location* below |
| `enableWAL` | boolean | `true` | Enable Write-Ahead Logging for better concurrency |
| `busyTimeout` | number | `5000` | Milliseconds to wait for locked database |
| `migrationsTable` | string | `schema_migrations` | Table name for migration tracking |

### WAL Mode

**Enabled (default):** Better for multi-player servers, allows concurrent reads during writes.

**Disabled:** Use when database is on network filesystem (NFS, SMB) where WAL doesn't work reliably.

### File Location

Database path resolution order (the chosen path and its source are logged
once at startup as `Database file: <path> (source: ...)`):

1. **Explicit config wins.** An absolute `database.filename` is used as-is.
   A relative value resolves against the **resource root** — except that a
   legacy relative value that only exists relative to the server working
   directory (e.g. a bare `hmp-hogwarts-discipline.db` in the server root
   from older installs) keeps that existing file.
2. **Discovered existing DB.** With no explicit value, the newest non-empty
   `hmp-hogwarts-discipline.db` found in the resource root, `./data/`,
   `./db/`, the resources folder, the server root, or the working directory
   is used.
3. **Portable default.** Otherwise the DB is created at
   `data/hmp-hogwarts-discipline.db` inside the resource (directory
   auto-created, migrations run automatically on first start).

To relocate the database, set an absolute path or a resource-relative path
in `config/default.json`, e.g. `"filename": "F:/YourServer/data/discipline.db"`.
The directory is created automatically if missing; ensure it is writable by
the server process.

## Server Configuration

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `port` | number | `27015` | Server port (informational) |
| `host` | string | `0.0.0.0` | Bind address (informational) |
| `resourceName` | string | `hmp-hogwarts-discipline` | Resource identifier |

These are primarily for reference; actual server binding is controlled by ArcaneMP's `server.json`.

## UI Configuration

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `enabled` | boolean | `true` | Enable/disable CEF UI |
| `defaultPage` | string | `dashboard` | Page to show on UI open |
| `theme` | string | `system` | `light`, `dark`, or `system` (follows OS) |
| `language` | string | `hu` | Legacy mirror of top-level `locale` (`hu`/`en`); prefer `locale` |
| `requestTimeoutMs` | number | `30000` | Timeout (ms) for UI-to-server requests in `sendUIAction`/`sendAction`; kept as a safety net if the server does not respond. The client/CEF page mirror this default from `config/default.json` when the config file cannot be read directly, so keep them in sync if you change it |

## Case Broadcasts

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `broadcast.enabled` | boolean | `true` | Send participant-only minimal (`{caseId, eventType}`) in-game notifications when a case is created/updated/assigned or a witness is added. Recipients are online case participants (reporter, subject, assignee, witnesses) who may read the case. Set to `false` to disable all broadcasts |

### Available Pages

- `dashboard` - Overview with stats, pending decisions, per-status counts, and recently updated cases
- `cases` - Case list with advanced filters (search, severity, status, type, assignee, dates, sort) and pagination
- `case_detail` - Full case view with evidence, witnesses, and timeline
- `case_create` - New case form
- `case_edit` - Edit existing case
- `witnesses` - Witness statements for selected case (case selector is searchable)
- `witness_create` - Submit witness statement
- `characters` - Character search and profiles (with repeat-offender dossier)
- `character_detail` - Full character profile
- `audit_log` - Audit log viewer
- `permissions` - Role management: search a character by name/ID and grant or revoke the internal roles (visible only with `discipline.permission.view` or server-admin status)
- `settings` - Language/notifications preferences, own character, about/version

### Role Management

Internal discipline roles (`student`, `prefect`, `professor`, `headmaster`,
`administrator`) are managed from the **Permissions** page (F7, Adminisztráció
group) or from chat (`/discipline role ...`). The checks are server-side
permission gates (server admins/owners detected
via `serverAdmins`/`serverAdminGroups`/auto-detection always bypass them):

| Action | Permission | Default holders |
|--------|------------|-----------------|
| View a character's roles (`roles:list`, `characters:roles:get`, `/discipline role list`) | `discipline.permission.view` | professor, headmaster, administrator |
| Grant a role (`characters:roles:grant`, `/discipline role add`) | `discipline.permission.grant` | headmaster, administrator |
| Revoke a role (`characters:roles:revoke`, `/discipline role remove`) | `discipline.permission.revoke` | headmaster, administrator |

Rules: characters are resolved by ID or (full) name with the usual
ambiguity handling; roles must be one of the five seeded names (or a
configured custom role, below); granting an
already-held role is an idempotent no-op; revoking `administrator` from the
last remaining administrator is refused ("Cannot remove the last
administrator"); every successful change is audited as `role_assigned` /
`role_revoked` with actor, target character, role, and optional reason.
Granting a non-administrator role (e.g. `professor`) never makes the target a
server admin.

#### External rank mapping (`roleMapping` + `roleMappingAutoAssign`)

With `"roleMappingAutoAssign": true`, on player connect (and when an external
character-provider event fires) the server reads the player's external
roles/groups from the same read-only discovery sources used for admin
detection (academy-ui `data/permissions.json`/`data/roles.json`, sibling
admin/role resource files, server-root admin-data files such as
`hu-admin-owners`, and group-shaped runtime player fields) and assigns each
mapped discipline role. Example:

```json
"roleMapping": {
  "teacher": "professor", "instructor": "professor", "oktato": "professor",
  "tanar": "professor", "director": "headmaster", "igazgato": "headmaster",
  "moderator": "prefect", "prefektus": "prefect",
  "admin": "administrator", "owner": "administrator"
}
```

Keys are matched case-insensitively; values must be built-in role ids (or
configured `customRoles` ids) — unknown targets are skipped. Mapping is
**additive only**: it never removes roles, never downgrades a higher role,
never revokes a manual grant, and never consults `config.serverAdmins` (that
is the admin bypass, not a role grant). New assignments are logged once per
player at connect (`Role mapping applied for ...`). With
`roleMappingAutoAssign: false` (default) or an empty `roleMapping`, nothing
changes.

#### Custom roles (`customRoles`)

Servers with their own ranks can define extra discipline roles in config:

```json
"customRoles": [
  { "id": "auror", "labels": { "hu": "Auror", "en": "Auror" },
    "permissions": ["discipline.case.read_all", "discipline.witness.read_all"] }
]
```

- `id` must be unique and must not collide with the five built-in ids —
  built-in roles cannot be redefined and their permissions cannot be changed
  via config (collision entries are rejected with a startup warning).
- `permissions` must only contain existing seeded permission strings;
  unknown strings are rejected with a startup warning and skipped, never
  inserted.
- Custom roles are seeded into the roles table at startup, appear in
  `roles:list` and the Permissions page (alongside built-ins, badged
  "Custom role"), are grantable/revocable via UI and
  `/discipline role add|remove`, can be targets of `roleMapping`, and their
  permissions count toward effective permissions. Removing an entry from
  config stops new grants of it (the row remains for existing holders).
- Display labels come from the role's own `labels` (hu/en) with fallback to
  `id` — no locale-file edits needed. Built-in display labels remain the
  localized `role_*` dictionary entries.
- Last-administrator protection is unchanged: only the `administrator` role
  counts; custom roles never count as administrator.

### Client-Side Preferences (Settings Page)

The **Settings** sidebar tab (System group) opens the settings page, visible
to all logged-in players. These preferences are stored
per client in `localStorage` only — no server config involved:

| Preference | Storage key | Default | Description |
|-----|------|---------|-------------|
| Language | `discipline.locale` | server `locale` | `hu` or `en`; overrides the server locale for this client only |
| Notifications | `discipline.notifications` | on (`1`) | When off, broadcast toasts (case created/updated/assigned, witness added, server notifications) are suppressed; direct UI feedback still shows |

The page also shows the signed-in character (house, year, roles; opens its
profile), the resource version (from `characters:me`), and an admin badge
when applicable.

### Repeat-Offender Thresholds

Derived from case data, no extra storage (see `shared/constants.ts`):

| Constant | Value | Meaning |
|-----|------|---------|
| `REPEAT_OFFENDER_MIN_30D` | `3` | Flag when the subject has ≥3 cases in the last 30 days |
| `REPEAT_OFFENDER_MIN_TOTAL` | `5` | …or ≥5 cases in total |
| `REPEAT_OFFENDER_WINDOW_DAYS` | `30` | Rolling window for the recent-cases count |
| `DOSSIER_RECENT_CASES` | `3` | Recent cases shown in the dossier |
| `TIMELINE_MAX_ENTRIES` | `200` | Cap on case-timeline entries |

## Discord Integration

Enable to send notifications to Discord channels via webhooks.

### Configuration

```json
{
  "integrations": {
    "discord": {
      "enabled": true,
      "webhookUrl": "https://discord.com/api/webhooks/YOUR_WEBHOOK_ID/YOUR_WEBHOOK_TOKEN",
      "events": [
        "case_created",
        "case_updated",
        "case_assigned",
        "case_closed",
        "witness_added",
        "witness_verified",
        "admin_provisioned"
      ]
    }
  }
}
```

### Creating a Webhook

1. Open Discord Server Settings → Integrations → Webhooks
2. Click "New Webhook"
3. Name it (e.g., "Hogwarts Discipline")
4. Select channel for notifications
5. Copy Webhook URL
6. Paste into `webhookUrl` config

### Event Payloads

All events send a JSON payload with:
```json
{
  "event": "case_created",
  "timestamp": 1702567890123,
  "data": { /* event-specific data */ }
}
```

### Example: Case Created

```json
{
  "event": "case_created",
  "timestamp": 1702567890123,
  "data": {
    "caseNumber": "DISC-241214-0001",
    "title": "Curfew Violation",
    "caseType": "curfew_violation",
    "priority": 2,
    "reportedBy": "Minerva McGonagall",
    "subjectCharacterId": "char-123"
  }
}
```

## Universal Character Provider

Character identity can be mirrored from an external character system —
the built-in academy/hmp adapters, an auto-discovered `*character*`
resource, or **any custom character script** via the generic
config-driven provider. This replaces the old
`integrations.externalCharacter` export-based placeholder (that key is
now unused). If nothing external resolves, linking falls back to a
local identity row built from the player's own identifiers — linking
never fails and the UI badge never gets stuck on the localized
“unknown” just because a provider is missing.

### Configuration

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `characterProvider` | string | `auto` | `auto`, `standalone`, `academy_characters`, `hmp_characters`, or `generic`. |
| `characterProviderDataDir` | string | _(unset)_ | Optional override for a known adapter's data directory (absolute, or relative to this resource's root). |
| `characterProviderConfig` | object/null | `null` | Generic provider source (see below). |
| `characterProviderIdentifiers` | string[]/null | `null` | Identity keys to try first when matching, e.g. `["steamId","discordId","license","serverId","nickname"]`. Default order: steam → discord → license → account/user → server/id → nickname/name/displayName. |

```json
{
  "characterProvider": "auto"
}
```

- **`auto`** — tries, in order: `academy_characters` (sibling
  `academy-characters/server/data/<nickname>.json`), `hmp_characters`
  (same layout), any discovered sibling `*character*` resource with
  parseable `server/data/*.json` characters, then the `generic`
  provider if configured, then fallback identities.
- **`academy_characters` / `hmp_characters`** — force that adapter.
- **`generic`** — force the `characterProviderConfig` source below.
- **`standalone`** — always discipline-local rows.

### Generic provider (any custom character script, config only)

External sources are opened **read-only**; discipline only ever writes
its own database. Paths are absolute or relative to this resource's
root. Matching uses the harvested player identities
(`serverId`, `id`, `accountId`, `userId`, `steamId`/`steam`/`steamHex`,
`discordId`/`discord`, `license`, `identifier`, nickname/name/
displayName, plus any `player.identifiers` entries such as
`steam:...`/`discord:...`/`license:...`), in
`characterProviderIdentifiers` order. The first adapter/identity that
matches supplies first+last (or a split full name), house, and year.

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
  },
  "characterProviderIdentifiers": ["steamId", "discordId", "license", "serverId", "nickname"]
}
```

| `sourceType` | Key fields |
|--------------|------------|
| `sqlite` | `dbPath`, `table`, `idColumns` (columns tried against every identity value), `firstNameColumn`/`lastNameColumn` or `fullNameColumn`, optional `houseColumn`, `yearColumn`, `resultIdColumn` (stable external id; defaults to the matched identity value). |
| `json_file` | `path` to one JSON file: an array of records, an id-keyed map, or `{ "characters": [...] }`. `idField`, `firstNameField`/`lastNameField` or `fullNameField`, optional `houseField`, `yearField`, `resultIdField`. |
| `json_dir` | `path` to a directory of per-character JSON files; same field mapping, matched by `idField` or filename stem. |
| `resource_export` | **Unsupported in this build.** No verified cross-resource export-call pattern exists in the shipped resources/types (only provider-side `Exports.register` was found), so this reports unavailable instead of inventing an API. Use sqlite/json sources. |
| `none` | No generic source. |

Table/column names must match `[A-Za-z0-9_]+` (they are interpolated
into the read-only SELECT; values are always bound parameters).

### Mirroring, fallback & identity matching

- Provider identity is authoritative and mirrored into the discipline
  `characters` table keyed by `(character_provider, external_id)`.
- Mirroring is an **idempotent upsert across all identity keys**:
  external id → server id → account id → legacy placeholder name.
  Repeated mirrors never duplicate rows and never surface unique
  constraint errors; if split rows exist for one person (e.g. a legacy
  “Student” row plus a boot-synced mirrored row), they are consolidated
  into the player-linked row — case/witness FKs, roles, and permission
  grants move over and the surviving id/history is preserved. A
  one-time warning is logged per affected character instead of errors
  on every retry.
- **Fallback:** when no provider resolves the player (not created yet,
  provider missing/incomplete), a local row is created once from the
  player's identifiers (display name → first/last, else nickname →
  “<nickname> Student”, else Unknown/Student) and reused thereafter.
  Linking therefore always succeeds after initialization; when a
  provider match appears later, the fallback row is upgraded in place.
- Case subjects/assignees resolve by discipline id, external id,
  mirrored/provider-only names (mirrored on demand — never raw text in
  FK columns), with clean ambiguous/not-found errors.

### Start order & live updates

Order-independent: detection runs per action, a full sync runs at
resource start, and academy events (`academy:player:entered`,
`academy:character:created`, `academy:character:edited`,
`academy:alt:switch`, `academy:sorting:finalize`) refresh mirrors
immediately. Installing the provider before discipline start is still
recommended so the boot sync mirrors everyone right away. A forced
provider that is absent logs one warning; players still link via
fallback identities.

## Admin Bootstrap Secret

For initial server setup without any administrators.

### Setting via Environment Variable

```bash
# Linux/macOS
export HMP_DISCIPLINE_ADMIN_BOOTSTRAP="YOUR_BOOTSTRAP_SECRET_HERE"

# Windows PowerShell
$env:HMP_DISCIPLINE_ADMIN_BOOTSTRAP = "YOUR_BOOTSTRAP_SECRET_HERE"
```

### Setting via Config File

```json
{
  "adminBootstrapSecret": "YOUR_BOOTSTRAP_SECRET_HERE"
}
```

### Usage

1. Set the bootstrap secret before first server start
2. Join server with desired admin character
3. Use chat command: `/discipline provision YOUR_BOOTSTRAP_SECRET_HERE`
4. Character receives Administrator role
5. **Remove bootstrap secret after use** (security)

### Security Notes

- Use long, random string (32+ characters)
- Never commit to version control
- Use environment variables in production
- Rotate periodically if needed

## Log Levels

| Level | Description |
|-------|-------------|
| `debug` | Verbose debugging info |
| `info` | General operational info (default) |
| `warn` | Warning conditions |
| `error` | Error conditions only |

Set via config or environment:

```json
{
  "logLevel": "debug"
}
```

## Runtime Configuration Changes

Some settings can be changed at runtime via the Admin UI (Settings page) or API:

### Via UI
1. Open UI as Administrator
2. Navigate to Settings page
3. Modify settings
4. Click Save

### Via API (Server Events)

```javascript
// From server script
Events.emit('discipline:config:set', 'case_auto_assign', true);
```

### Config Keys Available at Runtime

| Key | Type | Description |
|-----|------|-------------|
| `case_auto_assign` | boolean | Auto-assign new cases |
| `case_notify_assigned` | boolean | Notify on assignment |
| `case_notify_updates` | boolean | Notify on case updates |
| `witness_require_verification` | boolean | Require witness verification |
| `audit_retention_days` | number | Days to keep audit logs |
| `max_cases_per_page` | number | Default page size |
| `character_name_format` | string | Display format template |

## Configuration Precedence

1. **Database config** (runtime rows, highest)
2. **`config/default.json`** (the one shipped config file, edited by the server owner)
3. **Built-in defaults** (`getDefaultConfig()`, lowest)

Environment variables are not read by this resource.

## Example Production Config

```json
{
  "database": {
    "filename": "data/hmp-hogwarts-discipline.db",
    "enableWAL": true,
    "busyTimeout": 10000
  },
  "ui": {
    "enabled": true,
    "defaultPage": "dashboard",
    "theme": "dark",
    "language": "en"
  },
  "integrations": {
    "discord": {
      "enabled": true,
      "webhookUrl": "https://discord.com/api/webhooks/YOUR_WEBHOOK_ID/YOUR_WEBHOOK_TOKEN",
      "events": ["case_created", "case_closed", "witness_added", "admin_provisioned"]
    },
    "externalCharacter": {
      "enabled": false,
      "resourceName": "",
      "exportName": ""
    }
  },
  "logLevel": "info"
}
```

## Security Checklist

- [ ] Use environment variable for `adminBootstrapSecret`
- [ ] Store Discord webhook URL securely (not in git)
- [ ] Use absolute database path outside web root
- [ ] Ensure database directory permissions: `700` (owner only)
- [ ] Enable WAL mode for production
- [ ] Set appropriate `busyTimeout` for your load
- [ ] Configure audit retention per compliance requirements
- [ ] Disable `externalCharacter` if not used
- [ ] Use `logLevel: "warn"` or `"error"` in production
- [ ] Regular database backups configured