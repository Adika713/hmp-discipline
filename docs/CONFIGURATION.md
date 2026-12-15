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
    "filename": "hmp-hogwarts-discipline.db",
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

Native runtime admin signals (e.g. `isAdmin`/`isOwner` fields or `admin`
groups) are honored defensively if the server build exposes them. This build's
player type exposes no native admin/group API, so `serverAdmins` /
`serverAdminGroups` are the reliable mechanism. If the sibling `academy-ui`
resource's shared role files (`data/permissions.json` / `data/roles.json`)
exist, nicknames recorded there as admin are also honored (optional; absence
is fine — the resource is fully standalone without it).

Only server admins/owners or holders of the internal
`discipline.admin.provision` permission may run `/discipline provision create`.

## Database Configuration

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `filename` | string | `hmp-hogwarts-discipline.db` | Database file path (relative to server working directory) |
| `enableWAL` | boolean | `true` | Enable Write-Ahead Logging for better concurrency |
| `busyTimeout` | number | `5000` | Milliseconds to wait for locked database |
| `migrationsTable` | string | `schema_migrations` | Table name for migration tracking |

### WAL Mode

**Enabled (default):** Better for multi-player servers, allows concurrent reads during writes.

**Disabled:** Use when database is on network filesystem (NFS, SMB) where WAL doesn't work reliably.

### File Location

- Relative paths resolve from server working directory
- Use absolute paths for clarity: `/opt/arcanemp/data/discipline.db`
- Ensure directory exists and is writable by server process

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

- `dashboard` - Overview with stats and recent cases
- `cases` - Case list with filters and pagination
- `case_detail` - Full case view with evidence/witnesses
- `case_create` - New case form
- `case_edit` - Edit existing case
- `witnesses` - Witness statements for selected case
- `witness_create` - Submit witness statement
- `characters` - Character search and profiles
- `character_detail` - Full character profile
- `audit_log` - Audit log viewer

## Discord Integration

Enable to send notifications to Discord channels via webhooks.

### Configuration

```json
{
  "integrations": {
    "discord": {
      "enabled": true,
      "webhookUrl": "https://discord.com/api/webhooks/WEBHOOK_ID/WEBHOOK_TOKEN",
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

## External Character Provider

Character identity can be mirrored from an external character resource
instead of discipline-local rows. This replaces the old
`integrations.externalCharacter` export-based placeholder (that key is
now unused).

### Configuration

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `characterProvider` | string | `auto` | `auto`, `standalone`, `hmp_characters`, or `academy_characters`. |
| `characterProviderDataDir` | string | _(unset)_ | Optional override for the provider data directory: absolute path, or relative to this resource's root. |

```json
{
  "characterProvider": "auto"
}
```

- **`auto`** — uses `academy_characters` when its data directory exists,
  then `hmp_characters`, otherwise standalone discipline-local characters.
- **`academy_characters`** — forces the sibling `academy-characters`
  resource: one JSON file per account in `server/data/<sanitized-nickname>.json`
  (`first`, `last`, `sorting.house` after the sorting ceremony, plus
  `academy-menu/data/years.json` for the school year when present).
- **`hmp_characters`** — forces a sibling `hmp_characters` resource using
  the same JSON-per-account layout in its `server/data/` folder.
- **`standalone`** — always discipline-local characters, auto-created on
  first link (the original behaviour).

### Mirroring semantics

- Provider identity (first/last name, house, year) is authoritative and
  is mirrored into the discipline `characters` table, keyed by
  `(character_provider, external_id)` where `external_id` is the
  sanitized account nickname.
- When a provider is active, **no placeholder characters are created**
  for players who have a provider character. A legacy placeholder row
  already linked to the same player is upgraded in place (same
  discipline id, so roles/grants/case history survive).
- Players who have not finished creating their provider character are
  not linked yet; linking retries lazily on the next UI action/open
  (the header badge shows the localized “unknown” only until then).
- Case subjects/assignees resolve by discipline id, by mirrored
  external id (nickname), by name, and by provider-only names — the
  provider match is mirrored first and its discipline id is stored,
  never raw provider text.
- If a forced provider (`academy_characters`/`hmp_characters`) is not
  installed, discipline logs a warning at startup and creates no
  characters until the provider appears. Use `standalone` (or `auto`)
  to fall back to local rows.

### Start order & live updates

Order-independent by design: provider detection runs per action, a full
sync runs at resource start, and these provider events refresh the
affected mirror immediately — `academy:player:entered`,
`academy:character:created`, `academy:character:edited`,
`academy:alt:switch` (nickname argument), and
`academy:sorting:finalize` (nickname, house). Installing/starting the
provider resource before discipline is still recommended so the
boot-time sync mirrors everyone right away.

## Admin Bootstrap Secret

For initial server setup without any administrators.

### Setting via Environment Variable

```bash
# Linux/macOS
export HMP_DISCIPLINE_ADMIN_BOOTSTRAP="your-super-secret-key-here"

# Windows PowerShell
$env:HMP_DISCIPLINE_ADMIN_BOOTSTRAP = "your-super-secret-key-here"
```

### Setting via Config File

```json
{
  "adminBootstrapSecret": "your-super-secret-key-here"
}
```

### Usage

1. Set the bootstrap secret before first server start
2. Join server with desired admin character
3. Use chat command: `/discipline provision your-super-secret-key-here`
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
    "filename": "/opt/arcanemp/data/hmp-hogwarts-discipline.db",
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
      "webhookUrl": "https://discord.com/api/webhooks/...",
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