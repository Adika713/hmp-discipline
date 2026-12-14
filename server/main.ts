/// <reference path="./arcanemp-server.d.ts" />

import { join } from 'path';
import { initializeDatabase, closeDatabase } from './database';
import { initializeConfigManager, getConfigManager } from './config';
import { CharacterService, CaseService, WitnessService, AuditService, PermissionService, AdminService } from './services';
import { DISCIPLINE_CONSTANTS } from '../shared/constants';
import { Character, Case, WitnessStatement, ApiResponse, AuditLog } from '../shared/types';
import { generateId, now, createSuccessResponse, createErrorResponse, hasPermission as hasPerm, collectCaseParticipants, selectBroadcastRecipients } from '../shared/utils';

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
    const migrationsPath = join(process.cwd(), 'resources', 'hmp-hogwarts-discipline', 'migrations');
    
    console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Initializing database at: ${dbPath}`);
    console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Migrations path: ${migrationsPath}`);
    
    const dbManager = await initializeDatabase({ filename: dbPath }, migrationsPath);
    
    initializeConfigManager(dbManager);
    
    characterService = new CharacterService(dbManager);
    caseService = new CaseService(dbManager);
    witnessService = new WitnessService(dbManager);
    auditService = new AuditService(dbManager);
    permissionService = new PermissionService(dbManager);
    adminService = new AdminService(dbManager);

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

function checkPermission(player: Player, permission: string | string[]): boolean {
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

function linkPlayerCharacter(player: Player): Character | null {
  if (!isInitialized) return null;
  try {
    const serverId = player.serverId || player.id;
    let character = characterService.findByServerId(serverId);

    if (!character) {
      character = characterService.register({
        serverId,
        accountId: player.accountId || null,
        firstName: player.nickname || 'Unknown',
        lastName: 'Student',
        house: null,
        year: null,
        bloodStatus: null,
        wandWood: null,
        wandCore: null,
        wandLength: null,
        patronus: null,
        bio: null,
        avatarUrl: null,
        isActive: true
      });
    }

    player.disciplineCharacterId = character.id;
    player.disciplineAccountId = character.accountId || undefined;
    player.disciplinePermissions = permissionService.getEffectivePermissions(character.id);
    player.disciplineRoles = characterService.getRoles(character.id).map(r => r.role);
    player.disciplineIsAdmin = (player.disciplineRoles || []).includes('administrator');
    return character;
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] linkPlayerCharacter failed for ${player.nickname}:`, error);
    return null;
  }
}

Events.on('playerConnected', (player: Player) => {
  const character = linkPlayerCharacter(player);
  if (!character) {
    // Connected before initialization completed (or linking failed): retry.
    let attempts = 0;
    const retry = () => {
      attempts++;
      const linked = linkPlayerCharacter(player);
      if (linked) {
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

Events.on('discipline:case:create', (player: Player, data: any) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:case:create', createErrorResponse('Character not found'));
    return;
  }

  if (!checkPermission(player, 'discipline.case.create')) {
    auditService.log({
      action: 'unauthorized_access',
      actorId: character.id,
      actorName: `${character.firstName} ${character.lastName}`,
      targetType: 'case',
      targetId: null,
      targetName: null,
      details: { action: 'case_create', required: 'discipline.case.create' },
      ipAddress: null,
      userAgent: null
    });
    emitResponse(player, 'discipline:case:create', createErrorResponse('Insufficient permissions'));
    return;
  }

  try {
    const newCase = caseService.create({
      title: data.title,
      description: data.description,
      caseType: data.caseType,
      status: data.status || 'open',
      priority: data.priority || 2,
      reportedBy: character.id,
      assignedTo: data.assignedTo || null,
      subjectCharacterId: data.subjectCharacterId,
      incidentDate: data.incidentDate || now(),
      incidentLocation: data.incidentLocation || null,
      isConfidential: data.isConfidential || false,
      evidence: data.evidence || [],
      tags: []
    }, character.id, `${character.firstName} ${character.lastName}`);

    emitResponse(player, 'discipline:case:create', createSuccessResponse(newCase, 'Case created successfully'));
  } catch (error) {
    emitResponse(player, 'discipline:case:create', createErrorResponse(error instanceof Error ? error.message : 'Failed to create case'));
  }
});

Events.on('discipline:case:update', (player: Player, data: { id: string; updates: Partial<Case> }) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:case:update', createErrorResponse('Character not found'));
    return;
  }

  const existingCase = caseService.findById(data.id);
  if (!existingCase) {
    emitResponse(player, 'discipline:case:update', createErrorResponse('Case not found'));
    return;
  }

  const canUpdate = checkPermission(player, 'discipline.case.update') || 
    (checkPermission(player, 'discipline.case.update_own') && existingCase.reportedBy === character.id);
  
  if (!canUpdate) {
    emitResponse(player, 'discipline:case:update', createErrorResponse('Insufficient permissions'));
    return;
  }

  try {
    const updated = caseService.update(data.id, data.updates, character.id, `${character.firstName} ${character.lastName}`);
    if (updated) {
      emitResponse(player, 'discipline:case:update', createSuccessResponse(updated, 'Case updated successfully'));
    } else {
      emitResponse(player, 'discipline:case:update', createErrorResponse('Failed to update case'));
    }
  } catch (error) {
    emitResponse(player, 'discipline:case:update', createErrorResponse(error instanceof Error ? error.message : 'Failed to update case'));
  }
});

Events.on('discipline:case:assign', (player: Player, data: { id: string; assignedTo: string | null }) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:case:assign', createErrorResponse('Character not found'));
    return;
  }

  if (!checkPermission(player, 'discipline.case.assign')) {
    emitResponse(player, 'discipline:case:assign', createErrorResponse('Insufficient permissions'));
    return;
  }

  const updated = caseService.assign(data.id, data.assignedTo, character.id, `${character.firstName} ${character.lastName}`);
  if (updated) {
    emitResponse(player, 'discipline:case:assign', createSuccessResponse(updated, 'Case assigned successfully'));
  } else {
    emitResponse(player, 'discipline:case:assign', createErrorResponse('Case not found'));
  }
});

Events.on('discipline:case:close', (player: Player, data: { id: string; reason: string }) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:case:close', createErrorResponse('Character not found'));
    return;
  }

  if (!checkPermission(player, 'discipline.case.close')) {
    emitResponse(player, 'discipline:case:close', createErrorResponse('Insufficient permissions'));
    return;
  }

  const updated = caseService.close(data.id, character.id, data.reason, character.id, `${character.firstName} ${character.lastName}`);
  if (updated) {
    emitResponse(player, 'discipline:case:close', createSuccessResponse(updated, 'Case closed successfully'));
  } else {
    emitResponse(player, 'discipline:case:close', createErrorResponse('Case not found'));
  }
});

Events.on('discipline:witness:submit', (player: Player, data: any) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:witness:submit', createErrorResponse('Character not found'));
    return;
  }

  if (!checkPermission(player, 'discipline.witness.submit')) {
    emitResponse(player, 'discipline:witness:submit', createErrorResponse('Insufficient permissions'));
    return;
  }

  try {
    const witness = witnessService.submit({
      caseId: data.caseId,
      witnessCharacterId: character.id,
      statement: data.statement,
      status: data.status || 'pending'
    }, character.id, `${character.firstName} ${character.lastName}`);

    emitResponse(player, 'discipline:witness:submit', createSuccessResponse(witness, 'Witness statement submitted'));
  } catch (error) {
    emitResponse(player, 'discipline:witness:submit', createErrorResponse(error instanceof Error ? error.message : 'Failed to submit witness statement'));
  }
});

Events.on('discipline:character:register', (player: Player, data: any) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:character:register', createErrorResponse('Character not found'));
    return;
  }

  if (!checkPermission(player, 'discipline.character.register')) {
    emitResponse(player, 'discipline:character:register', createErrorResponse('Insufficient permissions'));
    return;
  }

  try {
    const newCharacter = characterService.register({
      serverId: data.serverId,
      accountId: data.accountId || null,
      firstName: data.firstName,
      lastName: data.lastName,
      house: data.house || null,
      year: data.year || null,
      bloodStatus: data.bloodStatus || null,
      wandWood: data.wandWood || null,
      wandCore: data.wandCore || null,
      wandLength: data.wandLength || null,
      patronus: data.patronus || null,
      bio: data.bio || null,
      avatarUrl: data.avatarUrl || null,
      isActive: true,
      createdBy: character.id
    });

    emitResponse(player, 'discipline:character:register', createSuccessResponse(newCharacter, 'Character registered successfully'));
  } catch (error) {
    emitResponse(player, 'discipline:character:register', createErrorResponse(error instanceof Error ? error.message : 'Failed to register character'));
  }
});

Events.on('discipline:character:lookup', (player: Player, data: { query?: string; serverId?: string; id?: string }) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:character:lookup', createErrorResponse('Character not found'));
    return;
  }

  if (!checkPermission(player, 'discipline.character.read')) {
    emitResponse(player, 'discipline:character:lookup', createErrorResponse('Insufficient permissions'));
    return;
  }

  let results: Character[] = [];
  
  if (data.id) {
    const found = characterService.findById(data.id);
    if (found) results = [found];
  } else if (data.serverId) {
    const found = characterService.findByServerId(data.serverId);
    if (found) results = [found];
  } else if (data.query) {
    results = characterService.search(data.query);
  } else {
    results = characterService.list(true, 1, 50).data;
  }

  emitResponse(player, 'discipline:character:lookup', createSuccessResponse(results));
});

Events.on('discipline:permission:check', (player: Player, data: { permission: string | string[] }) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:permission:check', createErrorResponse('Character not found'));
    return;
  }

  const result = checkPermission(player, data.permission);
  emitResponse(player, 'discipline:permission:check', createSuccessResponse({ hasPermission: result }));
});

Events.on('discipline:admin:provision', (player: Player, data: { secret: string }) => {
  if (!isInitialized) return;
  
  const character = getCharacterForPlayer(player);
  if (!character) {
    emitResponse(player, 'discipline:admin:provision', createErrorResponse('Character not found'));
    return;
  }

  try {
    const result = adminService.provisionAdmin(data.secret, character.id);
    if (result.success) {
      player.disciplineRoles = [...(player.disciplineRoles || []), 'administrator'];
      player.disciplinePermissions = permissionService.getEffectivePermissions(character.id);
      player.disciplineIsAdmin = true;
      emitResponse(player, 'discipline:admin:provision', createSuccessResponse({ role: 'administrator' }, 'Administrator role granted'));
    } else {
      emitResponse(player, 'discipline:admin:provision', createErrorResponse(result.error || 'Provisioning failed'));
    }
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] discipline:admin:provision failed:`, error);
    emitResponse(player, 'discipline:admin:provision', createErrorResponse(error instanceof Error ? error.message : 'Provisioning failed'));
  }
});

Events.onClient('discipline:ui:action', (player: Player, raw: any) => {
  const action = parsePayload(raw);
  if (!action || !action.requestId) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Malformed discipline:ui:action from ${player.nickname} (missing requestId)`);
    return;
  }
  if (!isInitialized) {
    emitResponse(player, action.requestId, createErrorResponse('Server not ready'));
    return;
  }

  let character = getCharacterForPlayer(player);
  if (!character) {
    // Lazy link: player connected before init or linking retry did not run yet.
    character = linkPlayerCharacter(player);
  }
  if (!character) {
    emitResponse(player, action.requestId, createErrorResponse('Character not found'));
    return;
  }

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
        emitResponse(player, action.requestId, createErrorResponse(`Internal error: ${error instanceof Error ? error.message : 'Failed to list cases'}`));
      }
      break;
    }
    case 'cases:get': {
      try {
        const caseData = caseService.findById(action.payload.id);
        emitResponse(player, action.requestId, createSuccessResponse(caseData));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:get failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(`Internal error: ${error instanceof Error ? error.message : 'Failed to load case'}`));
      }
      break;
    }
    case 'cases:create': {
      if (!checkPermission(player, 'discipline.case.create')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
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
        emitResponse(player, action.requestId, createSuccessResponse(newCase, 'Case created'));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:create failed:`, error);
        const msg = error instanceof Error ? error.message : 'Failed to create case';
        emitResponse(player, action.requestId, createErrorResponse(/FOREIGN KEY|constraint/i.test(msg) ? 'Invalid character reference - check subject and assignee character IDs' : msg));
      }
      break;
    }
    case 'cases:update': {
      const existingCase = caseService.findById(action.payload.id);
      if (!existingCase) {
        emitResponse(player, action.requestId, createErrorResponse('Case not found'));
        return;
      }
      const canUpdate = checkPermission(player, 'discipline.case.update') || 
        (checkPermission(player, 'discipline.case.update_own') && existingCase.reportedBy === character.id);
      if (!canUpdate) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      const updated = caseService.update(action.payload.id, action.payload.updates, character.id, `${character.firstName} ${character.lastName}`);
      if (updated) broadcastCaseEvent(updated, 'updated');
      emitResponse(player, action.requestId, createSuccessResponse(updated, 'Case updated'));
      break;
    }
    case 'cases:assign': {
      if (!checkPermission(player, 'discipline.case.assign')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      try {
        const previousAssignee = caseService.findById(action.payload.id)?.assignedTo || null;
        const updated = caseService.assign(action.payload.id, action.payload.assignedTo, character.id, `${character.firstName} ${character.lastName}`);
        if (updated) {
          broadcastCaseEvent(updated, 'assigned', previousAssignee && previousAssignee !== action.payload.assignedTo ? [previousAssignee] : []);
        }
        emitResponse(player, action.requestId, createSuccessResponse(updated, 'Case assigned'));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] cases:assign failed:`, error);
        const msg = error instanceof Error ? error.message : 'Failed to assign case';
        emitResponse(player, action.requestId, createErrorResponse(/FOREIGN KEY|constraint/i.test(msg) ? 'Invalid character reference - check assignee character ID' : msg));
      }
      break;
    }
    case 'cases:close': {
      if (!checkPermission(player, 'discipline.case.close')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      const updated = caseService.close(action.payload.id, character.id, action.payload.reason, character.id, `${character.firstName} ${character.lastName}`);
      emitResponse(player, action.requestId, createSuccessResponse(updated, 'Case closed'));
      break;
    }
    case 'witnesses:list': {
      try {
        const witnesses = witnessService.findByCase(action.payload.caseId);
        emitResponse(player, action.requestId, createSuccessResponse(witnesses));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] witnesses:list failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(`Internal error: ${error instanceof Error ? error.message : 'Failed to list witnesses'}`));
      }
      break;
    }
    case 'witnesses:submit': {
      if (!checkPermission(player, 'discipline.witness.submit')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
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
        emitResponse(player, action.requestId, createSuccessResponse(witness, 'Witness submitted'));
      } catch (error) {
        emitResponse(player, action.requestId, createErrorResponse(error instanceof Error ? error.message : 'Failed to submit witness'));
      }
      break;
    }
    case 'characters:me': {
      try {
        emitResponse(player, action.requestId, createSuccessResponse({
          id: character.id,
          firstName: character.firstName,
          lastName: character.lastName,
          house: character.house,
          year: character.year,
          isActive: character.isActive
        }));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] characters:me failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(`Internal error: ${error instanceof Error ? error.message : 'Failed to load character'}`));
      }
      break;
    }
    case 'characters:search': {
      if (!checkPermission(player, 'discipline.character.read')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      const results = action.payload.query ? characterService.search(action.payload.query) : characterService.list(true, 1, 50).data;
      emitResponse(player, action.requestId, createSuccessResponse(results));
      break;
    }
    case 'audit:list': {
      if (!checkPermission(player, 'discipline.admin.audit_read')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      try {
        const result = auditService.findAll(action.payload.filters || {}, action.payload.page || 1, action.payload.pageSize || 50);
        emitResponse(player, action.requestId, createSuccessResponse(result));
      } catch (error) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] audit:list failed:`, error);
        emitResponse(player, action.requestId, createErrorResponse(`Internal error: ${error instanceof Error ? error.message : 'Failed to load audit log'}`));
      }
      break;
    }
    case 'permissions:grant': {
      if (!checkPermission(player, 'discipline.permission.grant')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      const grant = permissionService.grantPermission(action.payload.characterId, action.payload.permission, character.id, action.payload.expiresAt, action.payload.reason);
      emitResponse(player, action.requestId, createSuccessResponse(grant, 'Permission granted'));
      break;
    }
    case 'permissions:revoke': {
      if (!checkPermission(player, 'discipline.permission.revoke')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      const success = permissionService.revokePermission(action.payload.characterId, action.payload.permission);
      emitResponse(player, action.requestId, createSuccessResponse({ success }, 'Permission revoked'));
      break;
    }
    case 'roles:assign': {
      if (!checkPermission(player, 'discipline.permission.grant')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      const assignment = permissionService.assignRole(action.payload.characterId, action.payload.role, character.id, action.payload.expiresAt, action.payload.reason);
      emitResponse(player, action.requestId, createSuccessResponse(assignment, 'Role assigned'));
      break;
    }
    case 'roles:revoke': {
      if (!checkPermission(player, 'discipline.permission.revoke')) {
        emitResponse(player, action.requestId, createErrorResponse('Insufficient permissions'));
        return;
      }
      const success = permissionService.revokeRole(action.payload.characterId, action.payload.role);
      emitResponse(player, action.requestId, createSuccessResponse({ success }, 'Role revoked'));
      break;
    }
    default:
      emitResponse(player, action.requestId, createErrorResponse(`Unknown action: ${action.type}`));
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
        let msg = `Cases (${result.total} total):\n`;
        for (const c of result.data) {
          msg += `#${c.caseNumber} - ${c.title} [${c.status}]\n`;
        }
        player.sendChat(msg);
      }
      break;
    case 'link': {
      const character = getCharacterForPlayer(player);
      if (!character) {
        console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] /discipline link failed for ${player.nickname}`);
        player.sendChat('Failed: Character not found - see server log');
        break;
      }
      const roles = characterService.getRoles(character.id).map(r => r.role);
      player.sendChat(`Linked character: ${character.firstName} ${character.lastName} (${character.id}) roles: ${roles.join(', ') || 'none'}`);
      break;
    }
    case 'provision':
      if (args[1] === 'create') {
        try {
          const provision = adminService.createProvisionSecret(24);
          player.sendChat(`Admin provisioning secret: ${provision.secret} (expires in 24h)`);
        } catch (error) {
          console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision create failed:`, error);
          player.sendChat('Failed: could not create provisioning secret (see server log)');
        }
      } else if (args[1]) {
        const character = getCharacterForPlayer(player);
        if (!character) {
          console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision redeem without linked character for ${player.nickname}`);
          player.sendChat('Failed: Character not found - wait a moment after joining, then try again');
          break;
        }
        try {
          const result = adminService.provisionAdmin(args[1], character.id);
          if (result.success) {
            player.disciplineRoles = [...(player.disciplineRoles || []), 'administrator'];
            player.disciplinePermissions = permissionService.getEffectivePermissions(character.id);
            player.disciplineIsAdmin = true;
          }
          player.sendChat(result.success ? 'Administrator role granted!' : `Failed: ${result.error}`);
        } catch (error) {
          console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] provision redeem failed:`, error);
          player.sendChat(`Failed: ${error instanceof Error ? error.message : 'Provisioning failed'}`);
        }
      } else {
        player.sendChat('Usage: /discipline provision <secret> (create one with /discipline provision create)');
      }
      break;
    case 'help':
    default:
      player.sendChat('/discipline ui - Open disciplinary UI');
      player.sendChat('/discipline cases list - List recent cases');
      player.sendChat('/discipline provision create - Create admin provisioning secret');
      player.sendChat('/discipline provision <secret> - Use provisioning secret');
      player.sendChat('/discipline link - Link (or show) your discipline character');
      break;
  }
});