import { DISCIPLINE_CONSTANTS } from './constants';

export type Role = typeof DISCIPLINE_CONSTANTS.ROLES[keyof typeof DISCIPLINE_CONSTANTS.ROLES];
export type Permission = typeof DISCIPLINE_CONSTANTS.PERMISSIONS[keyof typeof DISCIPLINE_CONSTANTS.PERMISSIONS];
export type CaseStatus = typeof DISCIPLINE_CONSTANTS.CASE_STATUS[keyof typeof DISCIPLINE_CONSTANTS.CASE_STATUS];
export type CasePriority = typeof DISCIPLINE_CONSTANTS.CASE_PRIORITY[keyof typeof DISCIPLINE_CONSTANTS.CASE_PRIORITY];
export type CaseType = typeof DISCIPLINE_CONSTANTS.CASE_TYPES[keyof typeof DISCIPLINE_CONSTANTS.CASE_TYPES];
export type WitnessStatus = typeof DISCIPLINE_CONSTANTS.WITNESS_STATUS[keyof typeof DISCIPLINE_CONSTANTS.WITNESS_STATUS];
export type AuditAction = typeof DISCIPLINE_CONSTANTS.AUDIT_ACTIONS[keyof typeof DISCIPLINE_CONSTANTS.AUDIT_ACTIONS];
export type UIPages = typeof DISCIPLINE_CONSTANTS.UI_PAGES[keyof typeof DISCIPLINE_CONSTANTS.UI_PAGES];
export type NotificationType = typeof DISCIPLINE_CONSTANTS.NOTIFICATION_TYPES[keyof typeof DISCIPLINE_CONSTANTS.NOTIFICATION_TYPES];

export interface RoleInfo {
  id: string;
  name: Role;
  displayName: string;
  description: string | null;
  hierarchyLevel: number;
  isSystem: boolean;
  createdAt: number;
}

export interface RoleCatalogEntry {
  /** Built-in role id, or a config-defined custom role id. */
  name: string;
  displayName: string;
  description: string | null;
  hierarchyLevel: number;
  permissions: Permission[];
  /** Config labels for custom roles (hu/en); built-ins use locale dicts instead. */
  labels?: { hu?: string; en?: string };
  /** True for config-defined roles via `customRoles`. */
  isCustom?: boolean;
}

export interface PermissionInfo {
  id: string;
  name: Permission;
  displayName: string;
  description: string | null;
  category: string;
  createdAt: number;
}

export interface DatabaseConfig {
  filename: string;
  enableWAL: boolean;
  busyTimeout: number;
  migrationsTable: string;
}

export interface ServerConfig {
  port: number;
  host: string;
  resourceName: string;
}

export interface UIConfig {
  enabled: boolean;
  defaultPage: UIPages;
  theme: 'light' | 'dark' | 'system';
  language: string;
  requestTimeoutMs?: number;
}

export interface IntegrationConfig {
  discord: {
    enabled: boolean;
    webhookUrl: string;
    events: string[];
  };
  externalCharacter: {
    enabled: boolean;
    resourceName: string;
    exportName: string;
  };
}

export interface CustomRoleConfig {
  /** Unique id; must not collide with built-in ids (student/prefect/professor/headmaster/administrator). */
  id: string;
  /** Localized display labels; missing locales fall back to `id`. */
  labels?: { hu?: string; en?: string };
  /** Seeded permission strings only (unknown strings are skipped with a startup warning). */
  permissions: string[];
  description?: string;
  hierarchyLevel?: number;
}

export interface Config {
  database: DatabaseConfig;
  server: ServerConfig;
  ui: UIConfig;
  /** Top-level locale: 'hu' (default) or 'en'. Canonical over ui.language. */
  locale?: 'hu' | 'en';
  /** Identifiers (serverId, accountId, nickname, name) treated as server admins/owners. */
  serverAdmins?: string[];
  /** Player group/role names treated as server admins/owners. */
  serverAdminGroups?: string[];
  /**
   * Role words treated as admin/owner during ecosystem auto-detection
   * (academy-ui/native role files + discovered admin files), matched
   * case-insensitively. Defaults to DEFAULT_ADMIN_ROLE_KEYWORDS (the exact
   * previously hardcoded list). An empty array disables word-based
   * detection (discovery stays fail-closed; explicit admin lists and
   * config.serverAdmins still work).
   */
  adminRoleKeywords?: string[];
  /**
   * External role/group name (case-insensitive) -> discipline role id
   * (one of the five built-ins, or a customRoles id). Only used when
   * roleMappingAutoAssign is true. Additive only: never removes roles.
   */
  roleMapping?: Record<string, string>;
  /** When true (and roleMapping non-empty), mapped external roles auto-assign on connect. Default false. */
  roleMappingAutoAssign?: boolean;
  /** Optional config-defined custom discipline roles (cannot redefine built-ins). Default []. */
  customRoles?: CustomRoleConfig[];
  /**
   * External character provider: 'auto' (default; academy_characters, then
   * hmp_characters, then the generic configured provider, then standalone),
   * 'standalone', 'hmp_characters', 'academy_characters', or 'generic'.
   * When an external provider is active, character identity is mirrored
   * from it; when nothing external resolves, linking falls back to a
   * local identity row built from the player's own identifiers instead
   * of failing.
   */
  characterProvider?: 'auto' | 'standalone' | 'hmp_characters' | 'academy_characters' | 'generic';
  /** Optional override for the provider data directory (absolute, or relative to the resource root). */
  characterProviderDataDir?: string;
  /** Generic provider source (custom SQLite/JSON character script) — see GenericCharacterProviderConfig. */
  characterProviderConfig?: GenericCharacterProviderConfig | null;
  /** Identity keys to try, in order, when matching external characters (e.g. ["steamId","discordId","nickname"]). */
  characterProviderIdentifiers?: string[] | null;
  broadcast?: BroadcastConfig;
  integrations: IntegrationConfig;
  adminBootstrapSecret: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

export interface BroadcastConfig {
  enabled: boolean;
}

/**
 * Generic external character source so ANY custom character script can be
 * plugged in via config only (read-only access; discipline never writes to
 * the external source). Paths are absolute or relative to this resource's
 * root. `resource_export` is currently unsupported in this ArcaneMP build
 * (no verified cross-resource call pattern); use sqlite/json sources.
 */
export interface GenericCharacterProviderConfig {
  sourceType: 'sqlite' | 'json_file' | 'json_dir' | 'resource_export' | 'none';
  // sqlite source
  dbPath?: string;
  table?: string;
  idColumns?: string[];
  firstNameColumn?: string;
  lastNameColumn?: string;
  fullNameColumn?: string;
  houseColumn?: string;
  yearColumn?: string;
  resultIdColumn?: string;
  // json_file / json_dir source
  path?: string;
  idField?: string;
  firstNameField?: string;
  lastNameField?: string;
  fullNameField?: string;
  houseField?: string;
  yearField?: string;
  resultIdField?: string;
  // resource_export source (unsupported in this build; reserved)
  resourceName?: string;
  exportName?: string;
}

export interface Character {
  id: string;
  serverId: string;
  accountId: string | null;
  /** External provider name ('academy_characters'/'hmp_characters') or null for standalone rows. */
  characterProvider?: string | null;
  /** Provider-side character identity (sanitized account nickname) or null for standalone rows. */
  externalId?: string | null;
  firstName: string;
  lastName: string;
  house: string | null;
  year: number | null;
  bloodStatus: string | null;
  wandWood: string | null;
  wandCore: string | null;
  wandLength: number | null;
  patronus: string | null;
  bio: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
  createdBy: string | null;
}

export interface CharacterProfile extends Character {
  roles: Role[];
  permissions: Permission[];
  caseCount: number;
  witnessCount: number;
}

export interface Case {
  id: string;
  caseNumber: string;
  title: string;
  description: string;
  caseType: CaseType;
  status: CaseStatus;
  priority: CasePriority;
  reportedBy: string;
  assignedTo: string | null;
  subjectCharacterId: string;
  subjectName?: string;
  reporterName?: string;
  assigneeName?: string | null;
  closedByName?: string | null;
  incidentDate: number;
  incidentLocation: string | null;
  evidence: Evidence[];
  tags: string[];
  isConfidential: boolean;
  closedAt: number | null;
  closedBy: string | null;
  closureReason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Evidence {
  id: string;
  caseId: string;
  type: 'document' | 'image' | 'testimony' | 'physical' | 'magical' | 'other';
  description: string;
  fileUrl: string | null;
  submittedBy: string;
  submittedAt: number;
  isVerified: boolean;
  verifiedBy: string | null;
  verifiedAt: number | null;
}

export interface WitnessStatement {
  id: string;
  caseId: string;
  witnessCharacterId: string;
  witnessName?: string;
  statement: string;
  status: WitnessStatus;
  submittedAt: number;
  verifiedAt: number | null;
  verifiedBy: string | null;
  disputedAt: number | null;
  disputedBy: string | null;
  disputeReason: string | null;
  retractedAt: number | null;
  retractedBy: string | null;
}

export interface AuditLog {
  id: string;
  action: AuditAction;
  actorId: string;
  actorName: string;
  targetType: 'case' | 'witness' | 'character' | 'permission' | 'role' | 'config' | 'system';
  targetId: string | null;
  targetName: string | null;
  details: Record<string, unknown>;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: number;
}

export interface PermissionGrant {
  id: string;
  characterId: string;
  permission: Permission;
  grantedBy: string;
  grantedAt: number;
  expiresAt: number | null;
  reason: string | null;
}

export interface RoleAssignment {
  id: string;
  characterId: string;
  role: Role;
  assignedBy: string;
  assignedAt: number;
  expiresAt: number | null;
  reason: string | null;
}

export interface AdminProvision {
  id: string;
  secretHash: string;
  characterId: string | null;
  usedAt: number | null;
  usedBy: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  /** Optional machine-readable error code (e.g. 'insufficient_permissions'). */
  code?: string;
  message?: string;
}

export interface UIAction {
  type: string;
  payload: Record<string, unknown>;
  requestId: string;
}

export interface UINotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  duration?: number;
  action?: {
    label: string;
    callback: string;
  };
}

export interface PlayerSession {
  player: unknown;
  characterId: string | null;
  accountId: string | null;
  permissions: Permission[];
  roles: Role[];
  isAdmin: boolean;
}

export type ServerEventMap = {
  'playerConnected': [unknown];
  'playerDisconnected': [unknown, string];
  'resourceStart': [string];
  'resourceStop': [string];
};

export type ClientEventMap = {
  'discipline:ui:open': [UIPages?, Record<string, unknown>?];
  'discipline:ui:close': [];
  'discipline:ui:update': [UIPages, Record<string, unknown>];
  'discipline:notification': [UINotification];
  'discipline:case:created': [Case];
  'discipline:case:updated': [Case];
  'discipline:case:assigned': [Case, string];
  'discipline:witness:added': [WitnessStatement];
  'discipline:permission:changed': [string, Permission[]];
};

export interface CaseFilters {
  status?: string;
  caseType?: string;
  reportedBy?: string;
  assignedTo?: string;
  subjectCharacterId?: string;
  priority?: number;
  /** Exact severity (priority 1-5). */
  severity?: number;
  fromDate?: number;
  toDate?: number;
  search?: string;
  /** Free text: title/description/case number + resolved participant names. */
  q?: string;
  /** Internal: participant character ids resolved from q (filled by CaseService). */
  participantIds?: string[];
  /** Name-or-id participant filters (resolved by CaseService.list). */
  subject?: string;
  reporter?: string;
  /** ISO date strings (converted by CaseService.list). */
  dateFrom?: string;
  dateTo?: string;
  /** createdAt_desc | createdAt_asc | updatedAt_desc | severity_desc | status */
  sort?: string;
}

export interface CharacterDossierStats {
  totalCases: number;
  openCases: number;
  casesLast30Days: number;
  lastCaseAt: number | null;
  repeatOffender: boolean;
  recentCases: Case[];
}

export interface CaseTimelineEntry {
  id: string;
  action: string;
  family: string;
  createdAt: number;
  actorId: string | null;
  actorName: string;
  summaryKey: string;
  summaryParams: Record<string, string>;
}

export interface AuditFilters {
  action?: string;
  actorId?: string;
  targetType?: string;
  targetId?: string;
  fromDate?: number;
  toDate?: number;
}