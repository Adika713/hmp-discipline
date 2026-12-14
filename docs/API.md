# API Reference

## Server Events (Client → Server)

### Case Management

| Event | Payload | Description |
|-------|---------|-------------|
| `discipline:case:create` | `{ title, description, caseType, status?, priority?, assignedTo?, subjectCharacterId, incidentDate?, incidentLocation?, isConfidential?, evidence? }` | Create new disciplinary case |
| `discipline:case:update` | `{ id, updates: Partial<Case> }` | Update existing case |
| `discipline:case:assign` | `{ id, assignedTo: string \| null }` | Assign case to investigator |
| `discipline:case:close` | `{ id, reason: string }` | Close case with reason |

### Witness Statements

| Event | Payload | Description |
|-------|---------|-------------|
| `discipline:witness:submit` | `{ caseId, statement, status? }` | Submit witness statement |

### Character Management

| Event | Payload | Description |
|-------|---------|-------------|
| `discipline:character:register` | `{ serverId, accountId?, firstName, lastName, house?, year?, bloodStatus?, wandWood?, wandCore?, wandLength?, patronus?, bio?, avatarUrl? }` | Register new character |
| `discipline:character:lookup` | `{ query?, serverId?, id? }` | Search/find characters |

### Permissions

| Event | Payload | Description |
|-------|---------|-------------|
| `discipline:permission:check` | `{ permission: string \| string[] }` | Check if player has permission |
| `discipline:admin:provision` | `{ secret: string }` | Use admin provisioning secret |

### UI Actions

| Event | Payload | Description |
|-------|---------|-------------|
| `discipline:ui:action` | `{ type, payload, requestId }` | Generic UI action (see below) |

#### UI Action Types

| Type | Payload | Response |
|------|---------|----------|
| `cases:list` | `{ filters?, page?, pageSize? }` | `PaginatedResponse<Case>` |
| `cases:get` | `{ id }` | `Case \| null` |
| `cases:create` | `CaseCreateData` | `Case` |
| `cases:update` | `{ id, updates }` | `Case` |
| `cases:assign` | `{ id, assignedTo }` | `Case` |
| `cases:close` | `{ id, reason }` | `Case` |
| `witnesses:list` | `{ caseId }` | `WitnessStatement[]` |
| `witnesses:submit` | `WitnessSubmitData` | `WitnessStatement` |
| `characters:search` | `{ query }` | `Character[]` |
| `audit:list` | `{ filters?, page?, pageSize? }` | `PaginatedResponse<AuditLog>` |
| `permissions:grant` | `{ characterId, permission, expiresAt?, reason? }` | `PermissionGrant` |
| `permissions:revoke` | `{ characterId, permission }` | `{ success: boolean }` |
| `roles:assign` | `{ characterId, role, expiresAt?, reason? }` | `RoleAssignment` |
| `roles:revoke` | `{ characterId, role }` | `{ success: boolean }` |

## Client Events (Server → Client)

### UI Events

| Event | Payload | Description |
|-------|---------|-------------|
| `discipline:ui:open` | `(page?, data?)` | Open UI to specific page |
| `discipline:ui:close` | - | Close UI |
| `discipline:ui:update` | `(page, data)` | Update UI page data |
| `discipline:ui:response` | `(requestId, response)` | Response to UI action |

### Notifications

| Event | Payload | Description |
|-------|---------|-------------|
| `discipline:notification` | `UINotification` | Show notification to player |

### Real-time Updates

| Event | Payload | Description |
|-------|---------|-------------|
| `discipline:case:created` | `Case` | New case created |
| `discipline:case:updated` | `Case` | Case updated |
| `discipline:case:assigned` | `(Case, assignedTo)` | Case assigned |
| `discipline:witness:added` | `WitnessStatement` | Witness added |
| `discipline:permission:changed` | `(characterId, permissions[])` | Permissions updated |

## Data Types

### Case

```typescript
interface Case {
  id: string;
  caseNumber: string;          // e.g., "DISC-241214-0001"
  title: string;
  description: string;
  caseType: CaseType;          // behavioral, curfew_violation, etc.
  status: CaseStatus;          // open, under_review, investigating, hearing_scheduled, hearing_complete, closed, appealed, archived
  priority: CasePriority;      // 1=Low, 2=Normal, 3=High, 4=Critical, 5=Emergency
  reportedBy: string;          // Character ID
  assignedTo: string \| null;  // Character ID
  subjectCharacterId: string;  // Character ID
  incidentDate: number;        // Unix timestamp
  incidentLocation: string \| null;
  evidence: Evidence[];
  tags: string[];
  isConfidential: boolean;
  closedAt: number \| null;
  closedBy: string \| null;
  closureReason: string \| null;
  createdAt: number;
  updatedAt: number;
}
```

### WitnessStatement

```typescript
interface WitnessStatement {
  id: string;
  caseId: string;
  witnessCharacterId: string;
  statement: string;
  status: WitnessStatus;       // pending, submitted, verified, disputed, retracted
  submittedAt: number;
  verifiedAt: number \| null;
  verifiedBy: string \| null;
  disputedAt: number \| null;
  disputedBy: string \| null;
  disputeReason: string \| null;
  retractedAt: number \| null;
  retractedBy: string \| null;
}
```

### Character

```typescript
interface Character {
  id: string;
  serverId: string;
  accountId: string \| null;
  firstName: string;
  lastName: string;
  house: string \| null;
  year: number \| null;
  bloodStatus: string \| null;
  wandWood: string \| null;
  wandCore: string \| null;
  wandLength: number \| null;
  patronus: string \| null;
  bio: string \| null;
  avatarUrl: string \| null;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
  createdBy: string \| null;
}
```

### AuditLog

```typescript
interface AuditLog {
  id: string;
  action: AuditAction;         // case_created, case_updated, witness_added, etc.
  actorId: string;
  actorName: string;
  targetType: 'case' \| 'witness' \| 'character' \| 'permission' \| 'role' \| 'config' \| 'system';
  targetId: string \| null;
  targetName: string \| null;
  details: Record<string, unknown>;
  ipAddress: string \| null;
  userAgent: string \| null;
  createdAt: number;
}
```

## Permissions List

### Case Permissions
- `discipline.case.create` - Create new cases
- `discipline.case.read` - Read cases involving own character
- `discipline.case.read_all` - Read all cases
- `discipline.case.update` - Update any case
- `discipline.case.update_own` - Update own cases
- `discipline.case.assign` - Assign cases
- `discipline.case.close` - Close cases
- `discipline.case.delete` - Delete cases

### Witness Permissions
- `discipline.witness.submit` - Submit witness statements
- `discipline.witness.read` - Read witnesses for own cases
- `discipline.witness.read_all` - Read all witnesses
- `discipline.witness.update` - Update witness statements
- `discipline.witness.delete` - Delete witness statements

### Character Permissions
- `discipline.character.register` - Register characters
- `discipline.character.read` - Read character profiles
- `discipline.character.read_all` - Read all character profiles
- `discipline.character.update` - Update character profiles
- `discipline.character.delete` - Delete character profiles

### Permission Management
- `discipline.permission.grant` - Grant permissions
- `discipline.permission.revoke` - Revoke permissions
- `discipline.permission.view` - View permissions

### Admin Permissions
- `discipline.admin.provision` - Provision administrators
- `discipline.admin.config` - Modify configuration
- `discipline.admin.audit_read` - Read audit log
- `discipline.admin.database` - Database operations

## Configuration Keys

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `case_auto_assign` | boolean | false | Auto-assign cases to available staff |
| `case_notify_assigned` | boolean | true | Notify when case assigned |
| `case_notify_updates` | boolean | true | Notify on case updates |
| `witness_require_verification` | boolean | true | Require verification for witnesses |
| `audit_retention_days` | number | 365 | Audit log retention period |
| `max_cases_per_page` | number | 25 | Default pagination size |
| `character_name_format` | string | `'{first} {last}'` | Character display format |

## Chat Commands

| Command | Permission Required | Description |
|---------|---------------------|-------------|
| `/discipline ui` | `discipline.case.read` | Open disciplinary UI |
| `/discipline cases list` | `discipline.case.read` | List recent cases in chat |
| `/discipline provision create` | `discipline.admin.provision` | Create admin secret |
| `/discipline provision <secret>` | None (any character) | Use provisioning secret |
| `/discipline help` | None | Show help |

## Database Schema

See `migrations/001_initial_schema.sql` for complete schema definition.