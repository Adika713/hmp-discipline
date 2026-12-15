import { Config, Character, Case, WitnessStatement, AuditLog, PermissionGrant, RoleAssignment, PaginatedResponse, ApiResponse, NotificationType, CustomRoleConfig } from './types';
import { DISCIPLINE_CONSTANTS, DEFAULT_ADMIN_ROLE_KEYWORDS } from './constants';

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

export function generateId(): string {
  return generateUUID();
}

export function generateCaseNumber(): string {
  const date = new Date();
  const year = date.getFullYear().toString().slice(-2);
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `DISC-${year}${month}${day}-${random}`;
}

export function now(): number {
  return Date.now();
}

export function sanitizeString(input: string, maxLength: number): string {
  return input.trim().slice(0, maxLength);
}

export function validateEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

export function hashSecret(secret: string): string {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export function verifySecret(secret: string, hash: string): boolean {
  return hashSecret(secret) === hash;
}

export function createSuccessResponse<T>(data: T, message?: string): ApiResponse<T> {
  return { success: true, data, message };
}

export function createErrorResponse(error: string, code?: string): ApiResponse<never> {
  return code ? { success: false, error, code } : { success: false, error };
}

export function paginate<T>(items: T[], page: number, pageSize: number): PaginatedResponse<T> {
  const total = items.length;
  const totalPages = Math.ceil(total / pageSize);
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  return {
    data: items.slice(start, end),
    total,
    page,
    pageSize,
    totalPages
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

export function omit<T extends Record<string, unknown>, K extends keyof T>(obj: T, keys: K[]): Omit<T, K> {
  const result = { ...obj };
  keys.forEach(key => delete result[key]);
  return result;
}

export function pick<T extends Record<string, unknown>, K extends keyof T>(obj: T, keys: K[]): Pick<T, K> {
  const result = {} as Pick<T, K>;
  keys.forEach(key => { if (key in obj) result[key] = obj[key]; });
  return result;
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function retry<T>(fn: () => Promise<T>, retries: number = 3, delay: number = 1000): Promise<T> {
  return fn().catch(err => {
    if (retries <= 0) throw err;
    return sleep(delay).then(() => retry(fn, retries - 1, delay * 2));
  });
}

export function formatTimestamp(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

export function parseTimestamp(timestamp: string | number): number {
  const parsed = typeof timestamp === 'string' ? Date.parse(timestamp) : timestamp;
  return isNaN(parsed) ? Date.now() : parsed;
}

export function getDefaultConfig(): Config {
  return {
    database: {
      // Relative to the resource root (see resolveDatabasePath in
      // server/database). Bare/legacy filenames are still honored.
      filename: 'data/hmp-hogwarts-discipline.db',
      enableWAL: true,
      busyTimeout: 5000,
      migrationsTable: 'schema_migrations'
    },
    server: {
      port: 27015,
      host: '0.0.0.0',
      resourceName: 'hmp-hogwarts-discipline'
    },
    ui: {
      enabled: true,
      defaultPage: 'dashboard',
      theme: 'system',
      language: 'hu',
      requestTimeoutMs: 30000
    },
    locale: 'hu',
    serverAdmins: [],
    serverAdminGroups: [],
    adminRoleKeywords: [...DEFAULT_ADMIN_ROLE_KEYWORDS],
    roleMapping: {},
    roleMappingAutoAssign: false,
    customRoles: [],
    characterProvider: 'auto',
    characterProviderConfig: null,
    characterProviderIdentifiers: null,
    broadcast: {
      enabled: true
    },
    integrations: {
      discord: {
        enabled: false,
        webhookUrl: '',
        events: []
      },
      externalCharacter: {
        enabled: false,
        resourceName: '',
        exportName: ''
      }
    },
    adminBootstrapSecret: '',
    logLevel: 'info'
  };
}

export function mergeConfig(defaultConfig: Config, userConfig: Partial<Config>): Config {
  return deepMerge(defaultConfig, userConfig);
}

function deepMerge(target: any, source: any): any {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    const sourceValue = source[key];
    const targetValue = target[key];
    if (isObject(sourceValue) && isObject(targetValue)) {
      result[key] = deepMerge(targetValue, sourceValue);
    } else if (sourceValue !== undefined) {
      result[key] = sourceValue;
    }
  }
  return result;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createNotification(
  type: NotificationType,
  title: string,
  message: string,
  duration: number = 5000,
  action?: { label: string; callback: string }
): { id: string; type: NotificationType; title: string; message: string; duration: number; action?: { label: string; callback: string } } {
  return {
    id: generateId(),
    type,
    title,
    message,
    duration,
    action
  };
}

export function hasPermission(permissions: string[], required: string | string[]): boolean {
  const requiredPerms = Array.isArray(required) ? required : [required];
  return requiredPerms.every(p => permissions.includes(p) || permissions.includes('discipline.admin.*'));
}

/**
 * Server-level admin/owner detection (pure, player-like object + config).
 * Checks, in order: explicit native-ish boolean fields if the runtime ever
 * exposes them, config serverAdmins identifiers (serverId/id/accountId/
 * nickname/name, case-insensitive), config serverAdminGroups against any
 * group/role-shaped player fields, and well-known admin group names.
 * Returns false on any error.
 */
export function isServerAdminOrOwner(playerLike: any, configLike?: any): boolean {
  try {
    if (!playerLike || typeof playerLike !== 'object') return false;
    if (playerLike.isAdmin === true || playerLike.isOwner === true || playerLike.admin === true || playerLike.owner === true) {
      return true;
    }
    const identifiers = [playerLike.serverId, playerLike.id, playerLike.accountId, playerLike.nickname, playerLike.name]
      .filter(v => v !== null && v !== undefined && String(v).trim() !== '')
      .map(v => String(v).trim().toLowerCase());
    const admins = Array.isArray(configLike?.serverAdmins) ? configLike.serverAdmins : [];
    if (admins.some((a: any) => identifiers.includes(String(a).trim().toLowerCase()))) {
      return true;
    }
    const groups: string[] = [];
    const collect = (v: any): void => {
      if (Array.isArray(v)) v.forEach(collect);
      else if (typeof v === 'string' && v.trim() !== '') groups.push(v.trim().toLowerCase());
    };
    collect(playerLike.groups);
    collect(playerLike.group);
    collect(playerLike.roles);
    collect(playerLike.role);
    collect(playerLike.serverGroups);
    const adminGroups = Array.isArray(configLike?.serverAdminGroups)
      ? configLike.serverAdminGroups.map((g: any) => String(g).trim().toLowerCase())
      : [];
    if (groups.some(g => adminGroups.includes(g))) return true;
    if (groups.some(g => ['admin', 'administrator', 'owner', 'server-admin', 'serveradmin'].includes(g))) return true;
    return false;
  } catch (error) {
    console.error('[hmp-hogwarts-discipline] isServerAdminOrOwner failed:', error);
    return false;
  }
}

export function hasRole(roles: string[], required: string | string[]): boolean {
  const requiredRoles = Array.isArray(required) ? required : [required];
  return requiredRoles.some(r => roles.includes(r));
}

export function getRolePermissions(role: string): string[] {
  const rolePermissions = DISCIPLINE_CONSTANTS.ROLE_PERMISSIONS[role as keyof typeof DISCIPLINE_CONSTANTS.ROLE_PERMISSIONS];
  return rolePermissions || [];
}

export function combinePermissions(roles: string[]): string[] {
  const permissions = new Set<string>();
  for (const role of roles) {
    const rolePerms = getRolePermissions(role);
    rolePerms.forEach(p => permissions.add(p));
  }
  return Array.from(permissions);
}

export const BUILT_IN_ROLE_IDS: string[] = Object.values(DISCIPLINE_CONSTANTS.ROLES);

/**
 * Normalize the `adminRoleKeywords` config value. A provided array is used
 * as-is (trimmed/lowercased/deduped; an empty array stays empty so
 * word-based detection is disabled while discovery remains fail-closed).
 * Anything else falls back to the default keyword list.
 */
export function normalizeAdminRoleKeywords(input: unknown): string[] {
  if (!Array.isArray(input)) return [...DEFAULT_ADMIN_ROLE_KEYWORDS];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of input) {
    if (typeof v !== 'string') continue;
    const w = v.trim().toLowerCase();
    if (w && !seen.has(w)) { seen.add(w); out.push(w); }
  }
  return out;
}

/**
 * Validate/normalize `customRoles` config entries (pure part: shape, id
 * validity, built-in collisions, duplicates). Permission-string validation
 * against the seeded permissions table happens at seed time in the
 * CharacterService (unknown strings are skipped with a warning).
 */
export function normalizeCustomRoles(input: unknown): { roles: CustomRoleConfig[]; warnings: string[] } {
  const warnings: string[] = [];
  const roles: CustomRoleConfig[] = [];
  if (input === undefined || input === null) return { roles, warnings };
  if (!Array.isArray(input)) {
    warnings.push('customRoles must be an array; ignoring config value');
    return { roles, warnings };
  }
  const seen = new Set<string>();
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') {
      warnings.push('customRoles entry ignored (not an object)');
      continue;
    }
    const e: any = entry;
    const id = typeof e.id === 'string' ? e.id.trim().toLowerCase() : '';
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) {
      warnings.push(`customRoles entry ignored (invalid id: ${String(e.id ?? '')})`);
      continue;
    }
    if (BUILT_IN_ROLE_IDS.includes(id)) {
      warnings.push(`customRoles entry ignored (id '${id}' collides with a built-in role and cannot be redefined)`);
      continue;
    }
    if (seen.has(id)) {
      warnings.push(`customRoles entry ignored (duplicate id '${id}')`);
      continue;
    }
    seen.add(id);
    const labels: { hu?: string; en?: string } = {};
    if (e.labels && typeof e.labels === 'object') {
      if (typeof e.labels.hu === 'string' && e.labels.hu.trim() !== '') labels.hu = e.labels.hu.trim().slice(0, 100);
      if (typeof e.labels.en === 'string' && e.labels.en.trim() !== '') labels.en = e.labels.en.trim().slice(0, 100);
    }
    const permissions: string[] = [];
    if (Array.isArray(e.permissions)) {
      for (const p of e.permissions) {
        if (typeof p === 'string' && p.trim() !== '' && !permissions.includes(p.trim())) permissions.push(p.trim());
      }
    }
    roles.push({
      id,
      labels,
      permissions,
      description: typeof e.description === 'string' && e.description.trim() !== '' ? e.description.trim().slice(0, 500) : undefined,
      hierarchyLevel: typeof e.hierarchyLevel === 'number' && Number.isFinite(e.hierarchyLevel) ? Math.trunc(e.hierarchyLevel) : undefined
    });
  }
  return { roles, warnings };
}

/**
 * Resolve external role/group names through `roleMapping` (pure).
 * Keys and values are matched case-insensitively; results are deduped by
 * internal role id. Validation that the internal id exists (built-in or
 * custom DB role) happens in the caller.
 */
export function resolveExternalRoleMapping(externalRoles: string[], mapping: Record<string, string> | null | undefined): Array<{ external: string; internal: string }> {
  const out: Array<{ external: string; internal: string }> = [];
  if (!mapping || typeof mapping !== 'object') return out;
  const normalized = new Map<string, string>();
  for (const [k, v] of Object.entries(mapping)) {
    if (typeof v !== 'string') continue;
    const key = String(k).trim().toLowerCase();
    const val = v.trim().toLowerCase();
    if (key && val && !normalized.has(key)) normalized.set(key, val);
  }
  if (normalized.size === 0) return out;
  const seenInternal = new Set<string>();
  for (const raw of externalRoles || []) {
    if (typeof raw !== 'string') continue;
    const external = raw.trim();
    const internal = normalized.get(external.toLowerCase());
    if (internal && !seenInternal.has(internal)) {
      seenInternal.add(internal);
      out.push({ external, internal });
    }
  }
  return out;
}

export function validateCaseInput(data: Partial<Case>): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (!data.title || data.title.trim().length === 0) {
    errors.push('Case title is required');
  } else if (data.title.length > DISCIPLINE_CONSTANTS.LIMITS.MAX_CASE_TITLE_LENGTH) {
    errors.push(`Case title must be ${DISCIPLINE_CONSTANTS.LIMITS.MAX_CASE_TITLE_LENGTH} characters or less`);
  }
  
  if (!data.description || data.description.trim().length === 0) {
    errors.push('Case description is required');
  } else if (data.description.length > DISCIPLINE_CONSTANTS.LIMITS.MAX_CASE_DESCRIPTION_LENGTH) {
    errors.push(`Case description must be ${DISCIPLINE_CONSTANTS.LIMITS.MAX_CASE_DESCRIPTION_LENGTH} characters or less`);
  }
  
  if (!data.caseType || !Object.values(DISCIPLINE_CONSTANTS.CASE_TYPES).includes(data.caseType)) {
    errors.push('Valid case type is required');
  }
  
  if (!data.subjectCharacterId || data.subjectCharacterId.trim().length === 0) {
    errors.push('Subject character is required');
  }
  
  return { valid: errors.length === 0, errors };
}

export function validateWitnessInput(data: Partial<WitnessStatement>): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (!data.statement || data.statement.trim().length === 0) {
    errors.push('Witness statement is required');
  } else if (data.statement.length > DISCIPLINE_CONSTANTS.LIMITS.MAX_WITNESS_STATEMENT_LENGTH) {
    errors.push(`Witness statement must be ${DISCIPLINE_CONSTANTS.LIMITS.MAX_WITNESS_STATEMENT_LENGTH} characters or less`);
  }
  
  if (!data.caseId || data.caseId.trim().length === 0) {
    errors.push('Case ID is required');
  }
  
  if (!data.witnessCharacterId || data.witnessCharacterId.trim().length === 0) {
    errors.push('Witness character ID is required');
  }
  
  return { valid: errors.length === 0, errors };
}

export interface CaseParticipantRecord {
  reportedBy?: string | null;
  subjectCharacterId?: string | null;
  assignedTo?: string | null;
}

export function collectCaseParticipants(
  caseRecord: CaseParticipantRecord,
  witnessCharacterIds: string[] = [],
  extraIds: string[] = []
): string[] {
  const seen = new Set<string>();
  const add = (id: string | null | undefined): void => {
    if (id) seen.add(id);
  };
  add(caseRecord?.reportedBy);
  add(caseRecord?.subjectCharacterId);
  add(caseRecord?.assignedTo);
  (witnessCharacterIds || []).forEach(add);
  (extraIds || []).forEach(add);
  return Array.from(seen);
}

export function selectBroadcastRecipients<T>(
  players: T[],
  participantIds: string[],
  getCharacterId: (player: T) => string | null,
  canRead: (player: T, characterId: string) => boolean
): T[] {
  const participants = new Set(participantIds || []);
  return (players || []).filter((player) => {
    const characterId = getCharacterId(player);
    return !!characterId && participants.has(characterId) && canRead(player, characterId);
  });
}

export function validateCharacterInput(data: Partial<Character>): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (!data.firstName || data.firstName.trim().length === 0) {
    errors.push('First name is required');
  } else if (data.firstName.length > DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_NAME_LENGTH) {
    errors.push(`First name must be ${DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_NAME_LENGTH} characters or less`);
  }
  
  if (!data.lastName || data.lastName.trim().length === 0) {
    errors.push('Last name is required');
  } else if (data.lastName.length > DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_NAME_LENGTH) {
    errors.push(`Last name must be ${DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_NAME_LENGTH} characters or less`);
  }
  
  if (data.bio && data.bio.length > DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_BIO_LENGTH) {
    errors.push(`Bio must be ${DISCIPLINE_CONSTANTS.LIMITS.MAX_CHARACTER_BIO_LENGTH} characters or less`);
  }
  
  return { valid: errors.length === 0, errors };
}