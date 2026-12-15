/**
 * Read-only per-player external role/group lookup for `roleMapping`
 * auto-assignment (Phase: external -> internal discipline role mapping).
 *
 * Sources mirror the admin auto-discovery ecosystem (never written to):
 * sibling admin/role-ish resources (academy-ui and folders whose name
 * contains admin, perm, role, owner, or staff):
 * `data/permissions.json`, `data/roles.json`, `data/charroles.json`,
 * explicit admin/owner/staff list files, plus server-root
 * `data/` JSON files whose names contain admin/owner/staff
 * (explicit-list files) and any group-shaped fields on the runtime
 * player object itself.
 *
 * Map-form files (identifier -> role/group) contribute the recorded role
 * words; explicit list files (admins/owners/staff lists) contribute the
 * word implied by the list key (admins -> "admin", owners -> "owner",
 * staff -> "staff", ...). `config.serverAdmins` is deliberately NOT a
 * source here: that is the admin bypass, not an external role grant.
 *
 * Results are cached for 30s per resources directory; failures yield an
 * empty result (fail closed — no auto-assignment).
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { isIdentifierLike, playerIdentifiers } from './adminDiscovery';

const RESOURCE_FILE_CANDIDATES = [
  'data/permissions.json',
  'data/roles.json',
  'data/charroles.json',
  'data/admins.json',
  'data/owners.json',
  'data/staff.json',
  'admins.json',
  'owners.json',
  'admin.json',
  'config.json',
  'config/admins.json',
  'config/owners.json',
  'config/permissions.json'
];

const LIST_KEYS: Array<{ key: string; synthesizedRole?: string }> = [
  { key: 'admins', synthesizedRole: 'admin' },
  { key: 'administrators', synthesizedRole: 'administrator' },
  { key: 'owners', synthesizedRole: 'owner' },
  { key: 'admin', synthesizedRole: 'admin' },
  { key: 'owner', synthesizedRole: 'owner' },
  { key: 'staff', synthesizedRole: 'staff' },
  { key: 'adminList', synthesizedRole: 'admin' },
  { key: 'ownerList', synthesizedRole: 'owner' },
  { key: 'adminsList', synthesizedRole: 'admin' },
  { key: 'ownersList', synthesizedRole: 'owner' },
  { key: 'adminIds', synthesizedRole: 'admin' },
  { key: 'ownerIds', synthesizedRole: 'owner' },
  { key: 'accountIds' },
  { key: 'identities' }
];

const IDENTIFIER_FIELDS = [
  'nickname', 'name', 'serverId', 'id', 'accountId', 'serial',
  'steam', 'steamId', 'discord', 'discordId', 'license', 'identifier'
];

const ROLE_VALUE_FIELDS = ['role', 'group', 'legacy', 'type'];

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_IDENTIFIERS = 1000;
const MAX_ROLES_PER_ID = 20;
const MAX_DEPTH = 4;
const CACHE_TTL_MS = 30000;

let cache: { at: number; resourcesDir: string; byIdentifier: Map<string, string[]> } | null = null;

export function clearExternalRoleMapCache(): void {
  cache = null;
}

function addRoles(out: Map<string, string[]>, identifier: unknown, roles: string[]): void {
  if (!isIdentifierLike(identifier)) return;
  const key = String(identifier).trim().toLowerCase();
  const clean: string[] = [];
  for (const r of roles) {
    if (typeof r !== 'string') continue;
    const v = r.trim();
    if (v && v.length <= 128 && !clean.some(c => c.toLowerCase() === v.toLowerCase())) clean.push(v);
  }
  if (clean.length === 0) return;
  if (!out.has(key)) {
    if (out.size >= MAX_IDENTIFIERS) return;
    out.set(key, clean.slice(0, MAX_ROLES_PER_ID));
    return;
  }
  const existing = out.get(key) as string[];
  for (const v of clean) {
    if (existing.length >= MAX_ROLES_PER_ID) break;
    if (!existing.some(c => c.toLowerCase() === v.toLowerCase())) existing.push(v);
  }
}

function roleCandidatesOf(value: any): string[] {
  const out: string[] = [];
  try {
    if (typeof value === 'string') {
      out.push(value);
    } else if (Array.isArray(value)) {
      for (const v of value) out.push(...roleCandidatesOf(v));
    } else if (value && typeof value === 'object') {
      for (const field of ROLE_VALUE_FIELDS) {
        const v = value[field];
        if (typeof v === 'string') out.push(v);
        else if (Array.isArray(v)) for (const item of v) if (typeof item === 'string') out.push(item);
      }
      const plural = value.roles ?? value.groups;
      if (Array.isArray(plural)) for (const item of plural) if (typeof item === 'string') out.push(item);
      else if (typeof plural === 'string') out.push(plural);
    }
  } catch (_) {}
  return out;
}

function identifierFieldsOf(value: any): string[] {
  const out: string[] = [];
  try {
    if (value && typeof value === 'object') {
      for (const field of IDENTIFIER_FIELDS) {
        const v = value[field];
        if (typeof v === 'string' && v.trim() !== '') out.push(v);
      }
      if (Array.isArray(value.identifiers)) {
        for (const entry of value.identifiers) if (typeof entry === 'string') out.push(entry);
      }
    }
  } catch (_) {}
  return out;
}

/**
 * Extract identifier -> external-role-words from one parsed JSON document.
 * `explicitKeysOnly` (server-root files) only honors list keys, matching
 * the admin discovery semantics.
 */
export function collectExternalRolesFromParsed(parsed: any, explicitKeysOnly: boolean, out: Map<string, string[]>): void {
  const walk = (value: any, depth: number): void => {
    if (out.size >= MAX_IDENTIFIERS || depth > MAX_DEPTH) return;
    try {
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (entry && typeof entry === 'object') {
            const roles = roleCandidatesOf(entry);
            for (const id of identifierFieldsOf(entry)) addRoles(out, id, roles);
          }
        }
        return;
      }
      if (!value || typeof value !== 'object') return;

      for (const { key, synthesizedRole } of LIST_KEYS) {
        const v = value[key];
        if (!synthesizedRole) continue;
        if (typeof v === 'string') addRoles(out, v, [synthesizedRole]);
        else if (Array.isArray(v)) {
          for (const entry of v) {
            if (typeof entry === 'string') addRoles(out, entry, [synthesizedRole]);
            else if (entry && typeof entry === 'object') {
              const roles = roleCandidatesOf(entry);
              if (roles.length === 0) roles.push(synthesizedRole);
              for (const id of identifierFieldsOf(entry)) addRoles(out, id, roles);
            }
          }
        } else if (v && typeof v === 'object') {
          const roles = roleCandidatesOf(v);
          if (roles.length === 0) roles.push(synthesizedRole);
          for (const id of identifierFieldsOf(v)) addRoles(out, id, roles);
        }
      }

      if (!explicitKeysOnly) {
        const listKeyNames = new Set(LIST_KEYS.map(l => l.key));
        for (const [key, entry] of Object.entries(value)) {
          if (listKeyNames.has(key)) continue;
          addRoles(out, key, roleCandidatesOf(entry));
        }
        for (const [key, entry] of Object.entries(value)) {
          if (listKeyNames.has(key)) continue;
          if (entry && typeof entry === 'object') walk(entry, depth + 1);
        }
      }
    } catch (_) {}
  };
  walk(parsed, 0);
}

function readJsonCapped(file: string): any | null {
  try {
    if (!existsSync(file)) return null;
    const st = statSync(file);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) return null;
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

function probeExternalFile(file: string, explicitKeysOnly: boolean, out: Map<string, string[]>): void {
  try {
    const parsed = readJsonCapped(file);
    if (parsed === null) return;
    collectExternalRolesFromParsed(parsed, explicitKeysOnly, out);
  } catch (_) {}
}

/** Read (30s-cached) identifier -> external role words for a resources dir. */
export function readExternalRoleMap(resourcesDir: string): Map<string, string[]> {
  try {
    const nowMs = Date.now();
    if (cache && cache.resourcesDir === resourcesDir && nowMs - cache.at < CACHE_TTL_MS) {
      return cache.byIdentifier;
    }
    const out = new Map<string, string[]>();
    if (resourcesDir && existsSync(resourcesDir)) {
      let resourceNames: string[] = [];
      try {
        resourceNames = readdirSync(resourcesDir, { withFileTypes: true })
          .filter(e => e.isDirectory())
          .map(e => e.name);
      } catch (_) {
        resourceNames = [];
      }
      for (const name of resourceNames) {
        const looksRoleish = /admin|perm|role|owner|staff/i.test(name) || name === 'academy-ui';
        if (!looksRoleish) continue;
        for (const rel of RESOURCE_FILE_CANDIDATES) {
          probeExternalFile(join(resourcesDir, name, rel), false, out);
        }
      }

      const serverRoot = join(resourcesDir, '..');
      try {
        const dataDir = join(serverRoot, 'data');
        if (existsSync(dataDir)) {
          for (const entry of readdirSync(dataDir, { withFileTypes: true })) {
            if (!entry.isFile()) continue;
            if (!/\.json$/i.test(entry.name)) continue;
            if (!/admin|owner|staff/i.test(entry.name)) continue;
            probeExternalFile(join(dataDir, entry.name), true, out);
          }
        }
      } catch (_) {}
    }
    cache = { at: nowMs, resourcesDir, byIdentifier: out };
    return out;
  } catch (_) {
    return new Map<string, string[]>();
  }
}

function dedupeRoles(roles: string[]): string[] {
  const out: string[] = [];
  for (const r of roles) {
    if (typeof r !== 'string') continue;
    const v = r.trim();
    if (v && !out.some(c => c.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
}

/** External role words recorded for any of the given identifiers. */
export function externalRolesForIdentifiers(resourcesDir: string, identifiers: string[]): string[] {
  try {
    const map = readExternalRoleMap(resourcesDir);
    const out: string[] = [];
    for (const raw of identifiers || []) {
      if (typeof raw !== 'string' || raw.trim() === '') continue;
      const found = map.get(raw.trim().toLowerCase());
      if (found) out.push(...found);
    }
    return dedupeRoles(out);
  } catch (_) {
    return [];
  }
}

function playerGroupRoles(playerLike: any): string[] {
  const out: string[] = [];
  try {
    if (!playerLike || typeof playerLike !== 'object') return out;
    const collect = (v: any): void => {
      if (Array.isArray(v)) v.forEach(collect);
      else if (typeof v === 'string' && v.trim() !== '') out.push(v.trim());
      else if (v && typeof v === 'object') out.push(...roleCandidatesOf(v));
    };
    collect(playerLike.groups);
    collect(playerLike.group);
    collect(playerLike.roles);
    collect(playerLike.role);
    collect(playerLike.serverGroups);
  } catch (_) {}
  return out;
}

/**
 * All external role/group words for a runtime player: recorded file roles
 * for any of the player's identifiers, plus group-shaped player fields.
 * `config.serverAdmins` is never consulted here.
 */
export function externalRolesForPlayer(playerLike: any, resourcesDir: string): string[] {
  try {
    const identifiers = playerIdentifiers(playerLike);
    try {
      const nick = String(playerLike?.nickname || playerLike?.name || '').trim();
      if (nick) identifiers.push(nick.toLowerCase());
    } catch (_) {}
    const fromFiles = externalRolesForIdentifiers(resourcesDir, identifiers);
    return dedupeRoles([...playerGroupRoles(playerLike), ...fromFiles]);
  } catch (_) {
    return [];
  }
}
