import { existsSync, readFileSync, readdirSync } from 'fs';
import { join, isAbsolute } from 'path';
import { getConfigManager } from '../config';

/**
 * External character providers.
 *
 * academy_characters (authoritative in the academy ecosystem) stores one
 * JSON file per account at resources/academy-characters/server/data/
 * <sanitized-nickname>.json with first/last/age/look/sorting/occupation.
 * Other academy resources read that directory directly; this module mirrors
 * the same convention. hmp_characters uses the same JSON-per-nickname layout
 * if such a resource is installed. When no provider is present (or
 * characterProvider is 'standalone'), discipline keeps its standalone rows.
 */

export type CharacterProviderMode = 'auto' | 'standalone' | 'hmp_characters' | 'academy_characters';

export interface ExternalCharacter {
  provider: string;
  externalId: string;
  firstName: string;
  lastName: string;
  house: string | null;
  year: number | null;
}

export interface ResolvedCharacterProvider {
  mode: 'external' | 'standalone' | 'external-unavailable';
  requested: string;
  provider: JsonCharacterProvider | null;
}

/** Same sanitization academy-characters uses for its per-account files. */
export function sanitizeExternalId(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

function resourceRoot(): string {
  // This file compiles to server/services/characterProvider.js.
  return join(__dirname, '..', '..');
}

const SKIP_FILES = new Set([
  'intros.json',
  'clothing.json',
  'character-titles.json',
  'permissions.json',
  'roles.json',
  'meta.json',
  'years.json',
  'occupations.json'
]);

export class JsonCharacterProvider {
  constructor(
    public readonly name: string,
    public readonly resourceName: string,
    private readonly dataDirOverride?: string,
    private readonly yearsFile?: string
  ) {}

  dataDir(): string {
    if (this.dataDirOverride) {
      return isAbsolute(this.dataDirOverride) ? this.dataDirOverride : join(resourceRoot(), this.dataDirOverride);
    }
    return join(resourceRoot(), '..', this.resourceName, 'server', 'data');
  }

  available(): boolean {
    try {
      return existsSync(this.dataDir());
    } catch (_) {
      return false;
    }
  }

  readByExternalId(externalId: unknown): ExternalCharacter | null {
    const id = sanitizeExternalId(externalId);
    if (!id) return null;
    try {
      const raw = JSON.parse(readFileSync(join(this.dataDir(), id + '.json'), 'utf8'));
      return this.toExternal(id, raw);
    } catch (_) {
      return null;
    }
  }

  readForNickname(nickname: unknown): ExternalCharacter | null {
    return this.readByExternalId(nickname);
  }

  listAll(limit: number = 500): ExternalCharacter[] {
    const dir = this.dataDir();
    let files: string[] = [];
    try {
      files = readdirSync(dir);
    } catch (_) {
      return [];
    }
    const out: ExternalCharacter[] = [];
    for (const file of files) {
      if (!file.endsWith('.json') || SKIP_FILES.has(file)) continue;
      const id = sanitizeExternalId(file.slice(0, -'.json'.length));
      if (!id) continue;
      try {
        const raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
        const ext = this.toExternal(id, raw);
        if (ext) out.push(ext);
        if (out.length >= limit) break;
      } catch (_) {}
    }
    return out;
  }

  private toExternal(id: string, raw: any): ExternalCharacter | null {
    if (!raw || typeof raw !== 'object') return null;
    const firstName = String(raw.firstName ?? raw.first ?? '').trim();
    const lastName = String(raw.lastName ?? raw.last ?? '').trim();
    if (!firstName || !lastName) return null;

    let house: string | null = null;
    if (raw.sorting && raw.sorting.ceremonyCompleted && typeof raw.sorting.house === 'string' && raw.sorting.house.trim()) {
      house = raw.sorting.house.trim();
    } else if (typeof raw.house === 'string' && raw.house.trim()) {
      house = raw.house.trim();
    }

    let year: number | null = null;
    const rawYear = Number(raw.year);
    if (Number.isInteger(rawYear) && rawYear > 0) {
      year = rawYear;
    } else if (this.yearsFile) {
      try {
        const years = JSON.parse(readFileSync(this.yearsFile, 'utf8'));
        const yearValue = Number(years?.[id]);
        if (Number.isInteger(yearValue) && yearValue > 0) year = yearValue;
      } catch (_) {}
    }

    return { provider: this.name, externalId: id, firstName, lastName, house, year };
  }
}

function createProvider(name: string, config: any): JsonCharacterProvider | null {
  const override = typeof config?.characterProviderDataDir === 'string' && config.characterProviderDataDir.trim()
    ? config.characterProviderDataDir.trim()
    : undefined;
  if (name === 'academy_characters') {
    return new JsonCharacterProvider(
      'academy_characters',
      'academy-characters',
      override,
      join(resourceRoot(), '..', 'academy-menu', 'data', 'years.json')
    );
  }
  if (name === 'hmp_characters') {
    return new JsonCharacterProvider('hmp_characters', 'hmp_characters', override, undefined);
  }
  return null;
}

export function resolveCharacterProvider(config?: any): ResolvedCharacterProvider {
  const rawRequested = String(config?.characterProvider ?? 'auto').trim().toLowerCase();
  const requested: string = ['standalone', 'hmp_characters', 'academy_characters'].includes(rawRequested)
    ? rawRequested
    : 'auto';

  if (requested === 'standalone') {
    return { mode: 'standalone', requested, provider: null };
  }

  if (requested !== 'auto') {
    const provider = createProvider(requested, config);
    if (provider && provider.available()) {
      return { mode: 'external', requested, provider };
    }
    // Explicitly forced but not installed: stay external (no placeholder
    // characters) and surface the misconfiguration in the logs instead of
    // silently falling back to standalone rows.
    return { mode: 'external-unavailable', requested, provider };
  }

  for (const name of ['academy_characters', 'hmp_characters']) {
    const provider = createProvider(name, config);
    if (provider && provider.available()) {
      return { mode: 'external', requested, provider };
    }
  }
  return { mode: 'standalone', requested, provider: null };
}

export function currentConfig(): any {
  try {
    return getConfigManager().getAll();
  } catch (_) {
    return null;
  }
}

export function getActiveCharacterProvider(config?: any): JsonCharacterProvider | null {
  const resolved = resolveCharacterProvider(config ?? currentConfig());
  return resolved.mode === 'external' ? resolved.provider : null;
}
