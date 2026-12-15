/// <reference path="./arcanemp-server.d.ts" />

import { join } from 'path';
import { existsSync, readFileSync } from 'fs';
import { initializeDatabase, closeDatabase } from './database';
import { initializeConfigManager, getConfigManager } from './config';
import { CharacterService, CaseService, WitnessService, AuditService, PermissionService, AdminService } from './services';
import { resolveCharacterProvider, collectPlayerIdentities, sanitizeExternalId, ResolvedCharacterProvider } from './services/characterProvider';
import { discoverAdminIdentifiers, playerIdentifiers, adminWordSetFromConfig } from './services/adminDiscovery';
import { externalRolesForPlayer, externalRolesForIdentifiers } from './services/externalRoles';
import { DISCIPLINE_CONSTANTS } from '../shared/constants';
import { Character, Case, WitnessStatement, ApiResponse, AuditLog } from '../shared/types';
import { generateId, now, createSuccessResponse, createErrorResponse, hasPermission as hasPerm, collectCaseParticipants, selectBroadcastRecipients, isServerAdminOrOwner as isServerAdminOrOwnerFromConfig, normalizeCustomRoles, resolveExternalRoleMapping } from '../shared/utils';
import { t, localizeMessage, getLocaleFromConfig, normalizeLocale, LOCALES, Locale } from '../shared/locales';

console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Server script loading...`);

// ArcaneMP Server types (provided by runtime)
declare const Events: {
  on(event: string, handler: (...args: any[]) => void): void;
  onClient(event: string, handler: (...args: any[]) => void): void;
  off(event: string, handler: (...args: any[]) => void): void;
  emit(event: string, ...args: any[]): void;
  once(event: string, handler: (...args: any[]) => void): void;
};

declare const PlayerManager: {
  getAll(): any[];
};

declare global {
  interface Player {
    disciplineCharacterId?: string;
    disciplineAccountId?: string;
    disciplinePermissions?: string[];
    disciplineRoles?: string[];
    disciplineIsAdmin?: boolean;
    serverId: string;
    id: string;
    accountId: string;
    nickname: string;
    sendChat(message: string): void;
    emit(event: string, ...args: any[]): void;
  }
}

let characterService: CharacterService;
let caseService: CaseService;
let witnessService: WitnessService;
let auditService: AuditService;
let permissionService: PermissionService;
let adminService: AdminService;
let isInitialized = false;

async function initialize(): Promise<void> {
  if (isInitialized) return;

  try {
    const configManager = initializeConfigManager(null);
    const config = configManager.getAll();
    
    const dbPath = config.database.filename;
    // Migrations ship inside the resource; resolve relative to this file so
    // the server working directory / folder name do not matter.
    let migrationsPath = join(__dirname, '..', 'migrations');
    if (!existsSync(migrationsPath)) {
      migrationsPath = join(process.cwd(), 'resources', DISCIPLINE_CONSTANTS.RESOURCE_NAME, 'migrations');
    }
    
    console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Migrations path: ${migrationsPath}`);
    
    const dbManager = await initializeDatabase({ filename: dbPath }, migrationsPath);
    
    initializeConfigManager(dbManager);
    
    characterService = new CharacterService(dbManager);
    caseService = new CaseService(dbManager);
    witnessService = new WitnessService(dbManager);
    auditService = new AuditService(dbManager);
    permissionService = new PermissionService(dbManager);
    adminService = new AdminService(dbManager);

    // Config-defined custom roles: seed/refresh their DB rows + permission
    // links (built-ins cannot be redefined; unknown permission strings are
    // skipped with a warning). No-op when customRoles is empty (default).
    try {
      const seededCustom = permissionService.seedCustomRoles((config as any).customRoles);
      for (const warning of seededCustom.warnings) {
        console.warn(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] customRoles: ${warning}`);
      }
      if (seededCustom.seeded.length) {
        console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Custom roles seeded from config: ${seededCustom.seeded.join(', ')}`);
      }
    } catch (customRoleError) {
      console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Custom role seeding failed:`, customRoleError);
    }

    // External character provider (auto-detected per characterProvider
    // config). Mirroring is repeatable and load-order independent: events
    // and lazy linking keep rows fresh even if the provider starts later.
    try {
      const resolved = resolveCharacterProvider(config);
      if (resolved.providers.length) {
        const mirrored = characterService.syncExternalCharacters(500, true);
        console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] External character provider active: ${resolved.providers.map(p => p.name).join(' + ')} (characterProvider=${resolved.requested}); mirrored ${mirrored} characters`);
      } else if (resolved.mode === 'external-unavailable') {
        console.warn(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characterProvider='${resolved.requested}' is configured but no usable external source was found; players link via fallback identities until a provider resolves`);
      } else {
        console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Standalone/fallback character mode (characterProvider=${resolved.requested}, no external provider detected)`);
      }
    } catch (providerError) {
      console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] External character provider init failed:`, providerError);
    }

    // Admin auto-detection summary (read-only discovery of ecosystem admin
    // files; config serverAdmins is unioned in at check time). Logs source
    // names and entry counts only — never player identifiers.
    try {
      const resourcesDir = join(__dirname, '..', '..');
      const discovered = discoverAdminIdentifiers(resourcesDir, (config as any).adminRoleKeywords);
      const configAdminCount = Array.isArray((config as any).serverAdmins) ? (config as any).serverAdmins.length : 0;
      if (discovered.sources.length) {
        const detail = discovered.sources.map(s => `${s.source} (${s.entries})`).join(', ');
        console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Admin auto-detection: ${detail}; total discovered identifiers: ${discovered.identifiers.size}; config serverAdmins entries: ${configAdminCount} (union)`);
      } else {
        console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Admin auto-detection: no discovered admin sources (fail-closed; config serverAdmins entries: ${configAdminCount})`);
      }
    } catch (adminDetectError) {
      console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Admin auto-detection failed (fail-closed):`, adminDetectError);
    }

    isInitialized = true;
    console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Initialized successfully`);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Initialization failed:`, error);
    throw error;
  }
}

function getCharacterForPlayer(player: Player): Character | null {
  if (player.disciplineCharacterId) {
    const character = characterService.findById(player.disciplineCharacterId);
    if (character) return character;
  }
  return linkPlayerCharacter(player);
}

function getPlayerPermissions(player: Player): string[] {
  if (!player.disciplineCharacterId) return [];
  return permissionService.getEffectivePermissions(player.disciplineCharacterId);
}

function getLocale(): Locale {
  try {
    return getLocaleFromConfig(getConfigManager().getAll());
  } catch (_) {
    return 'hu';
  }
}

function permDenied(): ApiResponse<never> {
  return createErrorResponse(t('insufficient_permissions', getLocale()), 'insufficient_permissions');
}

// --- Role management (Permissions page + /discipline role chat commands) ---
// Server-authoritative: every entry point re-checks permissions here
// (checkPermission already includes the server-admin/owner bypass), resolves
// the target character by ID or name, validates the role against the five
// built-in roles plus any config-defined custom roles, and audits changes.
const KNOWN_ROLE_NAMES = ['student', 'prefect', 'professor', 'headmaster', 'administrator'];

function normalizeRoleName(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

/** Built-ins + configured custom roles + any role row present in the DB catalog. */
function knownRoleNames(): string[] {
  const names = new Set<string>(KNOWN_ROLE_NAMES);
  try {
    const config: any = safeConfig();
    for (const r of normalizeCustomRoles(config?.customRoles).roles) names.add(r.id);
  } catch (_) {}
  try {
    for (const r of permissionService.listRoles()) names.add(String(r.name).toLowerCase());
  } catch (_) {}
  return [...names];
}

function isKnownRoleName(value: string): boolean {
  return knownRoleNames().includes(value);
}

function resolveRoleTarget(input: unknown): Character {
  return caseService.resolveCharacterReferenceForRoles(input);
}

function roleTargetError(error: unknown): ApiResponse<never> {
  const msg = error instanceof Error ? error.message : '';
  if (/character not found/i.test(msg) || /character is required/i.test(msg)) {
    return createErrorResponse(t('character_not_found', getLocale()));
  }
  return createErrorResponse(localizeMessage(msg || t('character_not_found', getLocale()), getLocale()));
}

function sanitizeRoleReason(value: unknown): string | undefined {
  const reason = String(value ?? '').trim();
  return reason ? reason.slice(0, 500) : undefined;
}

function buildRoleOverview(player: Player, target: Character): any {
  const assignments = characterService.getRoles(target.id);
  const serverAdmin = isServerAdminOrOwner(player);
  const isSelf = target.id === (getCharacterForPlayer(player)?.id || '');
  return {
    character: {
      id: target.id,
      firstName: target.firstName,
      lastName: target.lastName,
      house: target.house,
      year: target.year,
      isActive: target.isActive
    },
    roles: assignments.map(a => a.role),
    assignments,
    effectivePermissions: serverAdmin && isSelf
      ? Object.values(DISCIPLINE_CONSTANTS.PERMISSIONS)
      : permissionService.getEffectivePermissions(target.id),
    catalog: permissionService.listRoles(),
    viewer: {
      isAdmin: serverAdmin,
      isSelf,
      canView: checkPermission(player, 'discipline.permission.view'),
      canGrant: checkPermission(player, 'discipline.permission.grant'),
      canRevoke: checkPermission(player, 'discipline.permission.revoke')
    }
  };
}

function auditRoleChange(action: 'role_assigned' | 'role_revoked', actor: Character, target: Character, role: string, reason?: string): void {
  try {
    auditService.log({
      action,
      actorId: actor.id,
      actorName: `${actor.firstName} ${actor.lastName}`,
      targetType: 'character',
      targetId: target.id,
      targetName: `${target.firstName} ${target.lastName}`,
      details: { role, characterId: target.id, reason: reason || null },
      ipAddress: null,
      userAgent: null
    });
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] auditRoleChange(${action}) failed:`, error);
  }
}

function grantRoleToTarget(player: Player, actor: Character, targetInput: unknown, roleRaw: unknown, reasonRaw?: unknown): { ok: true; alreadyAssigned: boolean; overview: any } | { ok: false; response: ApiResponse<never> } {
  const role = normalizeRoleName(roleRaw);
  const known = knownRoleNames();
  if (!known.includes(role)) {
    return { ok: false, response: createErrorResponse(t('role_invalid', getLocale(), { roles: known.join(', ') }), 'invalid_role') };
  }
  let target: Character;
  try {
    target = resolveRoleTarget(targetInput);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] role target resolution failed:`, error instanceof Error ? error.message : error);
    return { ok: false, response: roleTargetError(error) };
  }
  const reason = sanitizeRoleReason(reasonRaw);
  const alreadyAssigned = characterService.hasRole(target.id, role as any);
  if (!alreadyAssigned) {
    permissionService.assignRole(target.id, role, actor.id, undefined, reason);
    auditRoleChange('role_assigned', actor, target, role, reason);
    if (target.id === actor.id) {
      try { setPlayerExpandos(player, target); } catch (_) {}
    }
  }
  return { ok: true, alreadyAssigned, overview: buildRoleOverview(player, target) };
}

function revokeRoleFromTarget(player: Player, actor: Character, targetInput: unknown, roleRaw: unknown, reasonRaw?: unknown): { ok: true; wasAssigned: boolean; overview: any } | { ok: false; response: ApiResponse<never> } {
  const role = normalizeRoleName(roleRaw);
  const known = knownRoleNames();
  if (!known.includes(role)) {
    return { ok: false, response: createErrorResponse(t('role_invalid', getLocale(), { roles: known.join(', ') }), 'invalid_role') };
  }
  let target: Character;
  try {
    target = resolveRoleTarget(targetInput);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] role target resolution failed:`, error instanceof Error ? error.message : error);
    return { ok: false, response: roleTargetError(error) };
  }
  const reason = sanitizeRoleReason(reasonRaw);
  const wasAssigned = characterService.hasRole(target.id, role as any);
  if (wasAssigned && role === 'administrator' && permissionService.countRoleHolders('administrator') <= 1) {
    return { ok: false, response: createErrorResponse(t('cannot_remove_last_administrator', getLocale()), 'last_administrator') };
  }
  const revoked = wasAssigned ? permissionService.revokeRole(target.id, role) : false;
  if (revoked) {
    auditRoleChange('role_revoked', actor, target, role, reason);
    if (target.id === actor.id) {
      try { setPlayerExpandos(player, target); } catch (_) {}
    }
  }
  return { ok: true, wasAssigned: revoked, overview: buildRoleOverview(player, target) };
}

// Optional ecosystem integration: if the sibling academy-ui resource keeps
// its shared admin role files, honor them (nickname -> "admin"). Absence of
// the files is fine; config serverAdmins/serverAdminGroups always work.
let ecosystemAdminCache: { at: number; nicknames: Set<string> } | null = null;

/** Configured admin role words (`adminRoleKeywords`); defaults to the exact previously hardcoded list when unset. */
function configuredAdminWords(): Set<string> {
  try {
    const config: any = safeConfig();
    return adminWordSetFromConfig(config?.adminRoleKeywords);
  } catch (_) {
    return adminWordSetFromConfig(undefined);
  }
}

function ecosystemAdminNicknames(): Set<string> {
  try {
    const nowMs = Date.now();
    if (ecosystemAdminCache && nowMs - ecosystemAdminCache.at < 30000) {
      return ecosystemAdminCache.nicknames;
    }
    const nicknames = new Set<string>();
    const base = join(__dirname, '..', '..', 'academy-ui', 'data');
    const mark = (nick: string) => nicknames.add(nick.trim().toLowerCase());
    try {
      const permsPath = join(base, 'permissions.json');
      if (existsSync(permsPath)) {
        const perms = JSON.parse(readFileSync(permsPath, 'utf8'));
        const words = configuredAdminWords();
        for (const [nick, role] of Object.entries(perms || {})) {
          if (words.has(String(role).trim().toLowerCase())) mark(nick);
        }
      }
    } catch (_) {}
    try {
      const rolesPath = join(base, 'roles.json');
      if (existsSync(rolesPath)) {
        const roles = JSON.parse(readFileSync(rolesPath, 'utf8'));
        const adminWords = configuredAdminWords();
        for (const [nick, entry] of Object.entries(roles || {})) {
          const e: any = entry as any;
          const candidates: string[] = [];
          if (typeof e === 'string') candidates.push(e);
          if (e && typeof e === 'object') {
            if (typeof e.legacy === 'string') candidates.push(e.legacy);
            if (Array.isArray(e.roles)) candidates.push(...e.roles.map((r: any) => String(r)));
            if (typeof e.role === 'string') candidates.push(e.role);
          }
          if (candidates.some(c => adminWords.has(c.trim().toLowerCase()))) mark(nick);
        }
      }
    } catch (_) {}
    ecosystemAdminCache = { at: nowMs, nicknames };
    return nicknames;
  } catch (_) {
    return new Set<string>();
  }
}

function isServerAdminOrOwner(player: Player): boolean {
  try {
    let config: any = null;
    try { config = getConfigManager().getAll(); } catch (_) {}
    if (isServerAdminOrOwnerFromConfig(player as any, config)) return true;
    const identifiers = playerIdentifiers(player as any);
    const nick = String((player as any).nickname || (player as any).name || '').trim().toLowerCase();
    if (nick && ecosystemAdminNicknames().has(nick)) return true;
    // Union with read-only discovered ecosystem admin/owner files (cached).
    // Empty discovery result = fail closed (no auto-admin).
    try {
      const discovered = discoveredAdminIdentifiers();
      if (discovered.size && identifiers.some(id => discovered.has(id))) return true;
    } catch (_) {}
    return false;
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] isServerAdminOrOwner failed:`, error);
    return false;
  }
}

let discoveredAdminCache: { at: number; identifiers: Set<string> } | null = null;

function discoveredAdminIdentifiers(): Set<string> {
  try {
    const nowMs = Date.now();
    if (discoveredAdminCache && nowMs - discoveredAdminCache.at < 30000) {
      return discoveredAdminCache.identifiers;
    }
    const resourcesDir = join(__dirname, '..', '..');
    const { identifiers } = discoverAdminIdentifiers(resourcesDir, [...configuredAdminWords()]);
    discoveredAdminCache = { at: nowMs, identifiers };
    return identifiers;
  } catch (_) {
    return new Set<string>();
  }
}

function checkPermission(player: Player, permission: string | string[]): boolean {
  if (isServerAdminOrOwner(player)) return true;
  const perms = getPlayerPermissions(player);
  const required = Array.isArray(permission) ? permission : [permission];
  return required.every(p => perms.includes(p) || perms.includes('discipline.admin.*'));
}

Events.on('resourceStart', async (resourceName: string) => {
  console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] resourceStart event received: ${resourceName}`);
  if (resourceName !== DISCIPLINE_CONSTANTS.RESOURCE_NAME) return;
  console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Initializing...`);
  await initialize();
});

Events.on('resourceStop', (resourceName: string) => {
  if (resourceName !== DISCIPLINE_CONSTANTS.RESOURCE_NAME) return;
  closeDatabase();
  isInitialized = false;
  console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Stopped`);
});

function safeConfig(): any {
  try {
    return getConfigManager().getAll();
  } catch (_) {
    return null;
  }
}

function resolvedProvider(): ResolvedCharacterProvider {
  return resolveCharacterProvider(safeConfig());
}

function setPlayerExpandos(player: Player, character: Character): void {
  player.disciplineCharacterId = character.id;
  player.disciplineAccountId = character.accountId || undefined;
  player.disciplinePermissions = permissionService.getEffectivePermissions(character.id);
  player.disciplineRoles = characterService.getRoles(character.id).map(r => r.role);
  player.disciplineIsAdmin = (player.disciplineRoles || []).includes('administrator') || isServerAdminOrOwner(player);
}

/**
 * Additive-only external -> discipline role mapping (`roleMapping` +
 * `roleMappingAutoAssign`, default off). Runs on connect and external
 * provider changes; never removes roles and never consults
 * config.serverAdmins (the admin bypass, not a role grant).
 */
function applyRoleMapping(character: Character, externalRoles: string[], label: string, player?: Player): void {
  try {
    const config: any = safeConfig();
    if (!config || config.roleMappingAutoAssign !== true) return;
    const mapping = config.roleMapping;
    if (!mapping || typeof mapping !== 'object' || Object.keys(mapping).length === 0) return;
    const results = characterService.applyExternalRoleMapping(
      character.id, externalRoles, mapping,
      (ext) => t('role_auto_assign_reason', getLocale(), { external: ext })
    );
    const newly = results.filter(r => r.assigned);
    if (newly.length) {
      console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Role mapping applied for ${label}: ${newly.map(r => `${r.external} -> ${r.internal}`).join(', ')}`);
      if (player) {
        const fresh = characterService.findById(character.id);
        if (fresh) setPlayerExpandos(player, fresh);
      }
    }
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Role mapping auto-assign failed:`, error);
  }
}

function applyRoleMappingForPlayer(player: Player, character: Character): void {
  try {
    const resourcesDir = join(__dirname, '..', '..');
    applyRoleMapping(character, externalRolesForPlayer(player as any, resourcesDir), player.nickname, player);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Role mapping lookup failed:`, error);
  }
}

const fallbackLinkWarned = new Set<string>();

function linkPlayerCharacter(player: Player): Character | null {
  if (!isInitialized) return null;
  try {
    const identities = collectPlayerIdentities(player);
    const serverId = identities.serverId || identities.id || null;
    const accountId = identities.accountId || null;
    const resolved = resolvedProvider();

    // 1) External provider chain: first adapter that knows this player.
    for (const provider of resolved.providers) {
      let ext: ReturnType<typeof provider.resolveForPlayer> = null;
      try {
        ext = provider.resolveForPlayer(identities);
      } catch (_) {
        ext = null;
      }
      if (!ext) continue;
      const character = characterService.mirrorExternal(ext, {
        playerServerId: serverId,
        accountId,
        legacyNickname: identities.nickname || null
      });
      if (character) {
        setPlayerExpandos(player, character);
        return character;
      }
    }

    // 2) Existing linked row (standalone row, earlier fallback, or an
    //    already-mirrored external row) — reuse, never duplicate.
    const existing = (serverId ? characterService.findByServerId(serverId) : null) ||
      (accountId ? (characterService.findByAccountId(accountId)[0] ?? null) : null);
    if (existing) {
      setPlayerExpandos(player, existing);
      return existing;
    }

    // 3) Universal fallback: build/find a local row from the player's own
    //    identifiers. Linking must not fail (or retry-spam) just because
    //    an external provider is missing/incomplete; a later external
    //    mirror upgrades this row in place.
    const fallback = characterService.ensureFallbackCharacter({
      serverId,
      accountId,
      nickname: identities.nickname || identities.name || null,
      displayName: identities.displayName || identities.nickname || identities.name || null
    });
    if (fallback) {
      const warnKey = identities.nickname || serverId || 'player';
      if (resolved.mode === 'external' || resolved.mode === 'external-unavailable') {
        if (!fallbackLinkWarned.has(warnKey)) {
          fallbackLinkWarned.add(warnKey);
          console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] No external character found for ${warnKey}; linked fallback identity "${fallback.firstName} ${fallback.lastName}" (will upgrade when a provider matches)`);
        }
      }
      setPlayerExpandos(player, fallback);
      return fallback;
    }
    return null;
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] linkPlayerCharacter failed for ${player.nickname}:`, error);
    return null;
  }
}

/**
 * Re-mirror the player's external character (identity may have been edited
 * or the player may have switched alts since connecting) and return the
 * freshest discipline row. Falls back to the given character on any issue.
 */
function refreshCharacterFromProvider(player: Player, character: Character): Character {
  try {
    const identities = collectPlayerIdentities(player);
    const resolved = resolvedProvider();
    for (const provider of resolved.providers) {
      let ext: ReturnType<typeof provider.resolveForPlayer> = null;
      try {
        ext = provider.resolveForPlayer(identities);
      } catch (_) {
        ext = null;
      }
      if (!ext) continue;
      const fresh = characterService.mirrorExternal(ext, {
        playerServerId: identities.serverId || identities.id || null,
        accountId: identities.accountId || null,
        legacyNickname: identities.nickname || null
      });
      if (fresh) return fresh;
    }
    return character;
  } catch (_) {
    return character;
  }
}

// External provider lifecycle: academy-characters announces the account
// nickname when a character is created/entered/edited or an alt is switched.
// Re-mirror immediately so discipline identity (and the F7 badge) stay fresh.
function onExternalProviderEvent(nick: unknown): void {
  try {
    if (!isInitialized) return;
    const resolved = resolvedProvider();
    const identities: Record<string, string> = { nickname: String(nick ?? '') };
    for (const provider of resolved.providers) {
      let ext: ReturnType<typeof provider.resolveForPlayer> = null;
      try {
        ext = provider.resolveForPlayer(identities);
      } catch (_) {
        ext = null;
      }
      if (ext) {
        const mirrored = characterService.mirrorExternal(ext, { legacyNickname: String(nick ?? '') || null });
        if (mirrored) {
          const resourcesDir = join(__dirname, '..', '..');
          applyRoleMapping(mirrored, externalRolesForIdentifiers(resourcesDir, [String(nick ?? '')]), String(nick ?? mirrored.id));
        }
      }
    }
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] External provider event handling failed:`, error);
  }
}

Events.on('academy:player:entered', onExternalProviderEvent);
Events.on('academy:character:created', onExternalProviderEvent);
Events.on('academy:character:edited', onExternalProviderEvent);
Events.on('academy:alt:switch', onExternalProviderEvent);
Events.on('academy:sorting:finalize', (nick: unknown, house: unknown) => {
  onExternalProviderEvent(nick);
  try {
    if (!isInitialized || typeof house !== 'string' || !house.trim()) return;
    const row = characterService.findByExternalIdAny(sanitizeExternalId(nick));
    if (row && row.house !== house.trim()) {
      characterService.update(row.id, { house: house.trim() });
    }
  } catch (_) {}
});

Events.on('playerConnected', (player: Player) => {
  const character = linkPlayerCharacter(player);
  if (!character) {
    // Connected before initialization completed (or linking failed): retry.
    let attempts = 0;
    const retry = () => {
      attempts++;
      const linked = linkPlayerCharacter(player);
      if (linked) {
        applyRoleMappingForPlayer(player, linked);
        console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Player linked on retry: ${player.nickname}`);
        return;
      }
      if (attempts >= 15) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Could not link character for ${player.nickname} after retries`);
        return;
      }
      setTimeout(retry, 2000);
    };
    setTimeout(retry, 2000);
    return;
  }

  auditService.log({
    action: 'login',
    actorId: character.id,
    actorName: `${character.firstName} ${character.lastName}`,
    targetType: 'system',
    targetId: null,
    targetName: null,
    details: { serverId: player.serverId },
    ipAddress: null,
    userAgent: null
  });

  console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Player connected: ${player.nickname} (${character.firstName} ${character.lastName})`);

  // Additive-only external role mapping (no-op unless roleMappingAutoAssign
  // is enabled with a non-empty roleMapping in config).
  applyRoleMappingForPlayer(player, character);
});

Events.on('playerDisconnected', (player: Player, reason: string) => {
  if (!isInitialized || !player.disciplineCharacterId) return;

  const character = characterService.findById(player.disciplineCharacterId);
  if (character) {
    auditService.log({
      action: 'logout',
      actorId: character.id,
      actorName: `${character.firstName} ${character.lastName}`,
      targetType: 'system',
      targetId: null,
      targetName: null,
      details: { reason },
      ipAddress: null,
      userAgent: null
    });
  }

  console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Player disconnected: ${player.nickname} (${reason})`);
});

Events.onClient('discipline:ui:action', (player: Player, raw: any) => {
  const action = parsePayload(raw);
  if (!action || !action.requestId) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Malformed discipline:ui:action from ${player.nickname} (missing requestId)`);
    return;
  }
  if (!isInitialized) {
    emitResponse(player, action.requestId, createErrorResponse(t('server_not_ready', getLocale())));
    return;
  }

  let character = getCharacterForPlayer(player);
  if (!character) {
    // Lazy link: player connected before init or linking retry did not run yet.
    character = linkPlayerCharacter(player);
  }
  if (!character) {
    emitResponse(player, action.requestId, createErrorResponse(t('character_not_found', getLocale())));
    return;
  }

  // Percent-fresh identity: expandos are unreliable across ArcaneMP event
  // wrappers, and the external character may have changed since connect.
  character = refreshCharacterFromProvider(player, character);
  setPlayerExpandos(player, character);

  handleUIAction(player, character, action);
});

function handleUIAction(player: Player, character: Character, action: { type: string; payload: any; requestId: string }): void {
  switch (action.type) {
    case 'cases:list': {
      try {
        const filters = action.payload.filters || {};
        const page = action.payload.page || 1;
        const pageSize = action.payload.pageSize || 25;
        const result = caseService.list(filters, page, pageSize);
        emitResponse(player, action.requestId, createSuccessResponse(result));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:list failed:`, error);
        const msg = error instanceof Error ? error.message : t('failed_list_cases', getLocale());
        emitResponse(player, action.requestId, createErrorResponse(localizeMessage(msg, getLocale())));
      }
      break;
    }
    case 'cases:statusCounts': {
      try {
        const counts = caseService.getStatusCounts();
        emitResponse(player, action.requestId, createSuccessResponse({ status: counts, counts }));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:statusCounts failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: error instanceof Error ? error.message : t('failed_list_cases', getLocale()) })));
      }
      break;
    }
    case 'cases:get': {
      try {
        const caseData = caseService.findById(action.payload.id);
        emitResponse(player, action.requestId, createSuccessResponse(caseData));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:get failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: error instanceof Error ? error.message : t('failed_load_case', getLocale()) })));
      }
      break;
    }
    case 'cases:create': {
      if (!checkPermission(player, 'discipline.case.create')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        const newCase = caseService.create({
          title: action.payload.title,
          description: action.payload.description,
          caseType: action.payload.caseType,
          status: action.payload.status || 'open',
          priority: action.payload.priority || 2,
          reportedBy: character.id,
          assignedTo: action.payload.assignedTo || null,
          subjectCharacterId: action.payload.subjectCharacterId,
          incidentDate: action.payload.incidentDate || now(),
          incidentLocation: action.payload.incidentLocation || null,
          isConfidential: action.payload.isConfidential || false,
          evidence: action.payload.evidence || [],
          tags: []
        }, character.id, `${character.firstName} ${character.lastName}`);
        broadcastCaseEvent(newCase, 'created');
        emitResponse(player, action.requestId, createSuccessResponse(newCase, t('case_created', getLocale())));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:create failed:`, error);
        const msg = error instanceof Error ? error.message : t('failed_create_case', getLocale());
        emitResponse(player, action.requestId, createErrorResponse(/FOREIGN KEY|constraint/i.test(msg) ? t('invalid_character_reference', getLocale()) : localizeMessage(msg, getLocale())));
      }
      break;
    }
    case 'cases:update': {
      const existingCase = caseService.findById(action.payload.id);
      if (!existingCase) {
        emitResponse(player, action.requestId, createErrorResponse(t('case_not_found', getLocale())));
        return;
      }
      const canUpdate = checkPermission(player, 'discipline.case.update') || 
        (checkPermission(player, 'discipline.case.update_own') && existingCase.reportedBy === character.id);
      if (!canUpdate) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      const updated = caseService.update(action.payload.id, action.payload.updates, character.id, `${character.firstName} ${character.lastName}`);
      if (updated) broadcastCaseEvent(updated, 'updated');
      emitResponse(player, action.requestId, createSuccessResponse(updated, t('case_updated', getLocale())));
      break;
    }
    case 'cases:assign': {
      if (!checkPermission(player, 'discipline.case.assign')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        const previousAssignee = caseService.findById(action.payload.id)?.assignedTo || null;
        const updated = caseService.assign(action.payload.id, action.payload.assignedTo, character.id, `${character.firstName} ${character.lastName}`);
        if (updated) {
          broadcastCaseEvent(updated, 'assigned', previousAssignee && previousAssignee !== action.payload.assignedTo ? [previousAssignee] : []);
        }
        emitResponse(player, action.requestId, createSuccessResponse(updated, t('case_assigned', getLocale())));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:assign failed:`, error);
        const msg = error instanceof Error ? error.message : t('failed_assign_case', getLocale());
        emitResponse(player, action.requestId, createErrorResponse(/FOREIGN KEY|constraint/i.test(msg) ? t('invalid_assignee_reference', getLocale()) : localizeMessage(msg, getLocale())));
      }
      break;
    }
    case 'cases:close': {
      if (!checkPermission(player, 'discipline.case.close')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      const updated = caseService.close(action.payload.id, character.id, action.payload.reason, character.id, `${character.firstName} ${character.lastName}`);
      emitResponse(player, action.requestId, createSuccessResponse(updated, t('case_closed', getLocale())));
      break;
    }
    case 'witnesses:list': {
      try {
        const witnesses = witnessService.findByCase(action.payload.caseId);
        emitResponse(player, action.requestId, createSuccessResponse(witnesses));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] witnesses:list failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: error instanceof Error ? error.message : t('failed_list_witnesses', getLocale()) })));
      }
      break;
    }
    case 'witnesses:submit': {
      if (!checkPermission(player, 'discipline.witness.submit')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        const witness = witnessService.submit({
          caseId: action.payload.caseId,
          witnessCharacterId: character.id,
          statement: action.payload.statement,
          status: action.payload.status || 'pending'
        }, character.id, `${character.firstName} ${character.lastName}`);
        const submittedCase = caseService.findById(witness.caseId);
        if (submittedCase) broadcastCaseEvent(submittedCase, 'witness:added');
        emitResponse(player, action.requestId, createSuccessResponse(witness, t('witness_submitted', getLocale())));
      } catch (error) {
        emitResponse(player, action.requestId, createErrorResponse(localizeMessage(error instanceof Error ? error.message : t('failed_submit_witness', getLocale()), getLocale())));
      }
      break;
    }
    case 'characters:me': {
      try {
        const locale = getLocale();
        const serverAdmin = isServerAdminOrOwner(player);
        const roles = characterService.getRoles(character.id).map(r => r.role);
        const isAdmin = serverAdmin || roles.includes('administrator');
        const permissions = isAdmin
          ? Object.values(DISCIPLINE_CONSTANTS.PERMISSIONS)
          : permissionService.getEffectivePermissions(character.id);
        emitResponse(player, action.requestId, createSuccessResponse({
          id: character.id,
          firstName: character.firstName,
          lastName: character.lastName,
          house: character.house,
          year: character.year,
          characterProvider: character.characterProvider || null,
          externalId: character.externalId || null,
          version: DISCIPLINE_CONSTANTS.VERSION,
          isActive: character.isActive,
          isAdmin,
          isServerAdmin: serverAdmin,
          roles,
          permissions,
          locale,
          strings: LOCALES[locale]
        }));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:me failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: error instanceof Error ? error.message : t('failed_load_character', getLocale()) })));
      }
      break;
    }
    case 'characters:search': {
      if (!checkPermission(player, 'discipline.character.read')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try { characterService.syncExternalCharacters(500); } catch (_) {}
      const results = action.payload.query ? characterService.search(action.payload.query) : characterService.list(true, 1, 50).data;
      emitResponse(player, action.requestId, createSuccessResponse(results));
      break;
    }
    case 'characters:dossier': {
      if (!checkPermission(player, 'discipline.character.read')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        const targetId = String(action.payload.id || '');
        const dossier = targetId ? characterService.getDossierStats(targetId) : null;
        if (!dossier) {
          emitResponse(player, action.requestId, createErrorResponse(t('character_not_found', getLocale())));
          return;
        }
        emitResponse(player, action.requestId, createSuccessResponse(dossier));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:dossier failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: error instanceof Error ? error.message : t('failed_load_character', getLocale()) })));
      }
      break;
    }
    case 'audit:list': {
      if (!checkPermission(player, 'discipline.admin.audit_read')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        const result = auditService.findAll(action.payload.filters || {}, action.payload.page || 1, action.payload.pageSize || 50);
        emitResponse(player, action.requestId, createSuccessResponse(result));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] audit:list failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: error instanceof Error ? error.message : t('failed_load_audit', getLocale()) })));
      }
      break;
    }
    case 'audit:caseTimeline': {
      try {
        const caseId = String(action.payload.caseId || action.payload.id || '');
        const caseData = caseId ? caseService.findById(caseId) : null;
        if (!caseData) {
          emitResponse(player, action.requestId, createErrorResponse(t('case_not_found', getLocale())));
          return;
        }
        const isParticipant = caseData.reportedBy === character.id ||
          caseData.assignedTo === character.id ||
          caseData.subjectCharacterId === character.id ||
          witnessService.findByCase(caseId).some(w => w.witnessCharacterId === character.id);
        if (!isParticipant && !checkPermission(player, 'discipline.case.read')) {
          emitResponse(player, action.requestId, permDenied());
          return;
        }
        const timeline = auditService.getCaseTimeline(caseId);
        emitResponse(player, action.requestId, createSuccessResponse(timeline));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] audit:caseTimeline failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: error instanceof Error ? error.message : t('failed_load_audit', getLocale()) })));
      }
      break;
    }
    case 'roles:list': {
      if (!checkPermission(player, 'discipline.permission.view')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        emitResponse(player, action.requestId, createSuccessResponse(permissionService.listRoles()));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] roles:list failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: t('failed_load_roles', getLocale()) })));
      }
      break;
    }
    case 'characters:roles:get': {
      if (!checkPermission(player, 'discipline.permission.view')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        const targetInput = action.payload.character ?? action.payload.characterId ?? action.payload.id ?? action.payload.query ?? '';
        const target = resolveRoleTarget(targetInput);
        emitResponse(player, action.requestId, createSuccessResponse(buildRoleOverview(player, target)));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:roles:get failed:`, error instanceof Error ? error.message : error);
        emitResponse(player, action.requestId, roleTargetError(error));
      }
      break;
    }
    case 'characters:roles:grant': {
      if (!checkPermission(player, 'discipline.permission.grant')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        const targetInput = action.payload.character ?? action.payload.characterId ?? action.payload.id ?? '';
        const result = grantRoleToTarget(player, character, targetInput, action.payload.role, action.payload.reason);
        if (!result.ok) {
          emitResponse(player, action.requestId, result.response);
          return;
        }
        emitResponse(player, action.requestId, createSuccessResponse(
          { alreadyAssigned: result.alreadyAssigned, ...result.overview },
          result.alreadyAssigned ? t('role_already_assigned', getLocale()) : t('role_assigned', getLocale())
        ));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:roles:grant failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: t('failed_grant_role', getLocale()) })));
      }
      break;
    }
    case 'characters:roles:revoke': {
      if (!checkPermission(player, 'discipline.permission.revoke')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      try {
        const targetInput = action.payload.character ?? action.payload.characterId ?? action.payload.id ?? '';
        const result = revokeRoleFromTarget(player, character, targetInput, action.payload.role, action.payload.reason);
        if (!result.ok) {
          emitResponse(player, action.requestId, result.response);
          return;
        }
        emitResponse(player, action.requestId, createSuccessResponse(
          { wasAssigned: result.wasAssigned, ...result.overview },
          result.wasAssigned ? t('role_revoked', getLocale()) : t('role_not_assigned', getLocale())
        ));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:roles:revoke failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(t('internal_error', getLocale(), { message: t('failed_revoke_role', getLocale()) })));
      }
      break;
    }
    case 'permissions:grant': {
      if (!checkPermission(player, 'discipline.permission.grant')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      const grant = permissionService.grantPermission(action.payload.characterId, action.payload.permission, character.id, action.payload.expiresAt, action.payload.reason);
      emitResponse(player, action.requestId, createSuccessResponse(grant, t('permission_granted', getLocale())));
      break;
    }
    case 'permissions:revoke': {
      if (!checkPermission(player, 'discipline.permission.revoke')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      const success = permissionService.revokePermission(action.payload.characterId, action.payload.permission);
      emitResponse(player, action.requestId, createSuccessResponse({ success }, t('permission_revoked', getLocale())));
      break;
    }
    case 'roles:assign': {
      if (!checkPermission(player, 'discipline.permission.grant')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      const assignment = permissionService.assignRole(action.payload.characterId, action.payload.role, character.id, action.payload.expiresAt, action.payload.reason);
      emitResponse(player, action.requestId, createSuccessResponse(assignment, t('role_assigned', getLocale())));
      break;
    }
    case 'roles:revoke': {
      if (!checkPermission(player, 'discipline.permission.revoke')) {
        emitResponse(player, action.requestId, permDenied());
        return;
      }
      const success = permissionService.revokeRole(action.payload.characterId, action.payload.role);
      emitResponse(player, action.requestId, createSuccessResponse({ success }, t('role_revoked', getLocale())));
      break;
    }
    default:
      emitResponse(player, action.requestId, createErrorResponse(t('unknown_action', getLocale(), { action: action.type })));
  }
}

function parsePayload(raw: any): any {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw || '{}')) || {};
  } catch {
    return {};
  }
}

function emitResponse(player: Player, requestId: string, response: ApiResponse): void {
  try {
    player.emit('discipline:ui:response', JSON.stringify({ requestId, response }));
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] emitResponse failed:`, error);
  }
}

function emitNotification(player: Player, notification: any): void {
  try {
    player.emit('discipline:notification', JSON.stringify(notification));
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] emitNotification failed:`, error);
  }
}

type CaseBroadcastEventType = 'created' | 'updated' | 'assigned' | 'witness:added';

const CASE_BROADCAST_EVENTS: Record<CaseBroadcastEventType, string> = {
  created: 'discipline:case:created',
  updated: 'discipline:case:updated',
  assigned: 'discipline:case:assigned',
  'witness:added': 'discipline:witness:added'
};

function canReadCaseForBroadcast(player: Player, characterId: string, participantSet: Set<string>): boolean {
  if (checkPermission(player, 'discipline.case.read_all')) return true;
  if (!checkPermission(player, 'discipline.case.read')) return false;
  return participantSet.has(characterId);
}

function broadcastCaseEvent(caseRecord: Case, eventType: CaseBroadcastEventType, extraParticipantIds: string[] = []): void {
  try {
    const broadcastConfig = getConfigManager().getAll().broadcast;
    if (broadcastConfig && broadcastConfig.enabled === false) return;
    if (!caseRecord || !caseRecord.id) return;

    const witnessIds = witnessService.findByCase(caseRecord.id).map(w => w.witnessCharacterId);
    const participants = collectCaseParticipants(caseRecord, witnessIds, extraParticipantIds);
    const participantSet = new Set(participants);

    const online = PlayerManager.getAll() || [];
    const wrappers = online.map(p => ({
      player: p as unknown as Player,
      characterId: (p as unknown as Player).disciplineCharacterId || null
    }));
    const recipients = selectBroadcastRecipients(
      wrappers,
      participants,
      w => w.characterId,
      w => w.characterId !== null && canReadCaseForBroadcast(w.player, w.characterId, participantSet)
    );

    const eventName = CASE_BROADCAST_EVENTS[eventType];
    const payload = JSON.stringify({ caseId: caseRecord.id, eventType });
    recipients.forEach(({ player }) => {
      try {
        player.emit(eventName, payload);
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] broadcast ${eventName} to ${player.nickname} failed:`, error);
      }
    });
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] broadcastCaseEvent(${eventType}) failed:`, error);
  }
}

Events.on('chatCommand', (player: Player, _message: string, command: string, args: string[]) => {
  if (command !== 'discipline') return;
  if (!isInitialized) return;
  
  const subcommand = args[0]?.toLowerCase();
  
  switch (subcommand) {
    case 'ui':
      try {
        player.emit('discipline:ui:toggle', JSON.stringify({ page: 'dashboard' }));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] ui open emit failed:`, error);
      }
      break;
    case 'cases':
      if (args[1] === 'list') {
        const result = caseService.list({}, 1, 10);
        let msg = `${t('chat_cases_header', getLocale(), { total: result.total })}\n`;
        for (const c of result.data) {
          msg += `#${c.caseNumber} - ${c.title} [${c.status}]${c.subjectName ? ` - ${c.subjectName}` : ''}\n`;
        }
        player.sendChat(msg);
      }
      break;
    case 'link': {
      const character = getCharacterForPlayer(player);
      if (!character) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] /discipline link failed for ${player.nickname}`);
        player.sendChat(t('chat_link_failed', getLocale()));
        break;
      }
      const roles = characterService.getRoles(character.id).map(r => r.role);
      const linkLocale = getLocale();
      player.sendChat(t('chat_linked', linkLocale, { name: `${character.firstName} ${character.lastName}`, id: character.id, roles: roles.join(', ') || t('chat_no_roles', linkLocale) }));
      break;
    }
    case 'provision':
      if (args[1] === 'create') {
        if (!isServerAdminOrOwner(player) && !checkPermission(player, 'discipline.admin.provision')) {
          player.sendChat(t('chat_provision_denied', getLocale()));
          break;
        }
        try {
          const provision = adminService.createProvisionSecret(24);
          player.sendChat(t('chat_provision_created', getLocale(), { secret: provision.secret }));
        } catch (error) {
          console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision create failed:`, error);
          player.sendChat(t('chat_provision_create_failed', getLocale()));
        }
      } else if (args[1]) {
        const character = getCharacterForPlayer(player);
        if (!character) {
          console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision redeem without linked character for ${player.nickname}`);
          player.sendChat(t('chat_provision_no_character', getLocale()));
          break;
        }
        try {
          const result = adminService.provisionAdmin(args[1], character.id);
          if (result.success) {
            player.disciplineRoles = [...(player.disciplineRoles || []), 'administrator'];
            player.disciplinePermissions = permissionService.getEffectivePermissions(character.id);
            player.disciplineIsAdmin = true;
          }
          player.sendChat(result.success ? t('administrator_role_granted', getLocale()) : t('chat_provision_failed_with_error', getLocale(), { error: localizeMessage(result.error || t('provisioning_failed', getLocale()), getLocale()) }));
        } catch (error) {
          console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision redeem failed:`, error);
          player.sendChat(t('chat_provision_failed_with_error', getLocale(), { error: localizeMessage(error instanceof Error ? error.message : t('provisioning_failed', getLocale()), getLocale()) }));
        }
      } else {
        player.sendChat(t('chat_provision_usage', getLocale()));
      }
      break;
    case 'role': {
      const roleLocale = getLocale();
      const chatAction = String(args[1] || '').toLowerCase();
      const actor = getCharacterForPlayer(player);
      if (!actor) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] /discipline role ${chatAction} failed for ${player.nickname}: no linked character`);
        player.sendChat(t('chat_link_failed', roleLocale));
        break;
      }
      // Character may be a multi-word full name, so for add/remove the role
      // is located as the first known-role token after the sub-action:
      // tokens before it are the character, tokens after it are the reason.
      const parseRoleArgs = (tokens: string[]): { characterRef: string; role: string; reason?: string } | null => {
        if (tokens.length < 2) return null;
        const known = new Set(knownRoleNames());
        const roleIndex = tokens.findIndex(tok => known.has(normalizeRoleName(tok)));
        if (roleIndex > 0) {
          return {
            characterRef: tokens.slice(0, roleIndex).join(' '),
            role: normalizeRoleName(tokens[roleIndex]),
            reason: tokens.slice(roleIndex + 1).join(' ') || undefined
          };
        }
        if (roleIndex === 0) return null;
        return {
          characterRef: tokens.slice(0, -1).join(' '),
          role: normalizeRoleName(tokens[tokens.length - 1]),
          reason: undefined
        };
      };
      try {
        if (chatAction === 'list') {
          if (!checkPermission(player, 'discipline.permission.view')) {
            player.sendChat(t('insufficient_permissions', roleLocale));
            break;
          }
          const characterRef = args.slice(2).join(' ');
          if (!characterRef) {
            player.sendChat(t('chat_role_usage', roleLocale));
            break;
          }
          const target = resolveRoleTarget(characterRef);
          const roles = characterService.getRoles(target.id).map(r => r.role);
          player.sendChat(t('chat_role_list', roleLocale, {
            name: `${target.firstName} ${target.lastName}`,
            roles: roles.join(', ') || t('chat_no_roles', roleLocale)
          }));
        } else if (chatAction === 'add') {
          if (!checkPermission(player, 'discipline.permission.grant')) {
            player.sendChat(t('insufficient_permissions', roleLocale));
            break;
          }
          const parsed = parseRoleArgs(args.slice(2));
          if (!parsed) {
            player.sendChat(t('chat_role_usage', roleLocale));
            break;
          }
          const result = grantRoleToTarget(player, actor, parsed.characterRef, parsed.role, parsed.reason);
          if (!result.ok) {
            player.sendChat(result.response.error || t('chat_role_failed', roleLocale));
            break;
          }
          const c = result.overview.character;
          player.sendChat(t(result.alreadyAssigned ? 'chat_role_already' : 'chat_role_added', roleLocale, { name: `${c.firstName} ${c.lastName}`, role: parsed.role }));
        } else if (chatAction === 'remove') {
          if (!checkPermission(player, 'discipline.permission.revoke')) {
            player.sendChat(t('insufficient_permissions', roleLocale));
            break;
          }
          const parsed = parseRoleArgs(args.slice(2));
          if (!parsed) {
            player.sendChat(t('chat_role_usage', roleLocale));
            break;
          }
          const result = revokeRoleFromTarget(player, actor, parsed.characterRef, parsed.role, parsed.reason);
          if (!result.ok) {
            player.sendChat(result.response.error || t('chat_role_failed', roleLocale));
            break;
          }
          const c = result.overview.character;
          player.sendChat(t(result.wasAssigned ? 'chat_role_removed' : 'chat_role_not_assigned', roleLocale, { name: `${c.firstName} ${c.lastName}`, role: parsed.role }));
        } else {
          player.sendChat(t('chat_role_usage', roleLocale));
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : '';
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] /discipline role ${chatAction} failed:`, error);
        if (/character not found/i.test(msg) || /character is required/i.test(msg)) {
          player.sendChat(t('character_not_found', roleLocale));
        } else if (msg.startsWith('Multiple characters match')) {
          player.sendChat(localizeMessage(msg, roleLocale));
        } else {
          player.sendChat(t('chat_role_failed', roleLocale));
        }
      }
      break;
    }
    case 'help':
    default: {
      const helpLocale = getLocale();
      player.sendChat(t('chat_help_ui', helpLocale));
      player.sendChat(t('chat_help_cases', helpLocale));
      player.sendChat(t('chat_help_provision_create', helpLocale));
      player.sendChat(t('chat_help_provision', helpLocale));
      player.sendChat(t('chat_help_link', helpLocale));
      player.sendChat(t('chat_help_role_list', helpLocale));
      player.sendChat(t('chat_help_role_add', helpLocale));
      player.sendChat(t('chat_help_role_remove', helpLocale));
      break;
    }
  }
});