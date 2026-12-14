/// <reference path="./arcanemp-client.d.ts" />

import { DISCIPLINE_CONSTANTS } from '../shared/constants';
import { UINotification, UIAction, ApiResponse } from '../shared/types';

const DISCIPLINE_URL = "fw://resources/hmp-hogwarts-discipline/ui/index.html";
let webview: any = null;
let isUIOpen = false;
let pendingRequests = new Map<string, (response: ApiResponse) => void>();
let requestIdCounter = 0;
let pageReady = false;
let pendingEmits: Array<{ event: string; data: any }> = [];

function emitToView(event: string, data: any): void {
  if (!webview) return;
  if (pageReady) {
    Web.emit(webview, event, data);
  } else {
    pendingEmits.push({ event, data });
  }
}

// Mirrors ui.requestTimeoutMs in config/default.json (default 30000).
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
let requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS;

function loadRequestTimeoutMs(): void {
  try {
    const req = (globalThis as any).require;
    if (typeof req !== 'function') return;
    const fs = req('fs');
    const candidates = [
      'resources/hmp-hogwarts-discipline/config/default.json',
      'config/default.json'
    ];
    for (const path of candidates) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path, 'utf-8'));
        const value = parseInt(String(parsed?.ui?.requestTimeoutMs), 10);
        if (Number.isFinite(value) && value > 0) {
          requestTimeoutMs = value;
          return;
        }
      } catch {
        // Try the next candidate path.
      }
    }
  } catch {
    // Client runtime without fs/require: keep the mirrored config default.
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

Events.on('resourceStart', (resourceName: string) => {
  if (resourceName !== DISCIPLINE_CONSTANTS.RESOURCE_NAME) return;

  try {
    loadRequestTimeoutMs();
    webview = Web.createView(DISCIPLINE_URL, {
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      zIndex: 200,
      visible: false,
      focus: false
    });

    Web.on(webview, 'discipline:ui:action', handleUIAction);
    Web.on(webview, 'discipline:ui:close', closeUI);
    Web.on(webview, 'discipline:ui:ready', () => {
      pageReady = true;
      const queued = pendingEmits;
      pendingEmits = [];
      queued.forEach(({ event, data }) => Web.emit(webview, event, data));
      console.log('[Discipline] WebView ready');
    });

    registerKeybinds();
    console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Client initialized`);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Client initialization error:`, error);
  }
});

Events.on('resourceStop', (resourceName: string) => {
  if (resourceName !== DISCIPLINE_CONSTANTS.RESOURCE_NAME) return;

  if (webview) {
    Web.destroyView(webview);
    webview = null;
  }
  if (pendingRequests.size > 0) {
    const resolvers = Array.from(pendingRequests.values());
    pendingRequests.clear();
    resolvers.forEach((resolve) => resolve({ success: false, error: 'UI closed' }));
  }
  pageReady = false;
  pendingEmits = [];
  isUIOpen = false;
});

Events.on('discipline:ui:open', (raw: any) => {
  const d = parsePayload(raw);
  openUI(d.page || 'dashboard', d.data);
});

Events.on('discipline:ui:close', () => {
  closeUI();
});

Events.on('discipline:ui:toggle', (raw: any) => {
  if (isUIOpen) {
    closeUI();
  } else {
    const d = parsePayload(raw);
    openUI(d.page || 'dashboard', d.data);
  }
});

Events.on('discipline:ui:update', (page: string, data: Record<string, unknown>) => {
  if (webview && isUIOpen) {
    emitToView('discipline:navigate', { page, data });
  }
});

Events.on('discipline:notification', (raw: any) => {
  const notification = parsePayload(raw) as UINotification;
  if (webview) {
    emitToView('discipline:notification', notification);
  }
});

Events.on('discipline:case:created', (raw: any) => {
  const caseData = parsePayload(raw);
  if (webview && isUIOpen) {
    emitToView('discipline:caseCreated', caseData);
  }
});

Events.on('discipline:case:updated', (raw: any) => {
  const caseData = parsePayload(raw);
  if (webview && isUIOpen) {
    emitToView('discipline:caseUpdated', caseData);
  }
});

Events.on('discipline:case:assigned', (raw: any) => {
  const caseData = parsePayload(raw);
  if (webview && isUIOpen) {
    emitToView('discipline:caseAssigned', caseData);
  }
});

Events.on('discipline:witness:added', (raw: any) => {
  const witness = parsePayload(raw);
  if (webview && isUIOpen) {
    emitToView('discipline:witnessAdded', witness);
  }
});

Events.on('discipline:permission:changed', (characterId: string, permissions: string[]) => {
  if (webview && isUIOpen) {
    emitToView('discipline:permissionsChanged', { characterId, permissions });
  }
});

Events.on('discipline:ui:response', (raw: any) => {
  const parsed = parsePayload(raw);
  const requestId: string = parsed.requestId;
  const response: ApiResponse = parsed.response;
  const resolver = pendingRequests.get(requestId);
  if (resolver) {
    pendingRequests.delete(requestId);
    resolver(response);
  }
  // Forward response to webview so UI can resolve its promise
  if (webview && isUIOpen) {
    emitToView('discipline:ui:response', { requestId, response });
  }
});

function handleUIAction(raw: any): void {
  const action = parsePayload(raw) as UIAction;
  Events.emitServer('discipline:ui:action', JSON.stringify(action));
}

function openUI(page: string, data?: Record<string, unknown>): void {
  if (!webview) return;

  isUIOpen = true;
  try {
    Web.showView(webview);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] showView failed:`, error);
  }
  emitToView('discipline:open', { page, data });
  try {
    Web.focusView(webview, true);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] focusView(true) failed:`, error);
  }
}

function closeUI(): void {
  isUIOpen = false;
  pendingEmits = [];
  if (pendingRequests.size > 0) {
    const resolvers = Array.from(pendingRequests.values());
    pendingRequests.clear();
    resolvers.forEach((resolve) => resolve({ success: false, error: 'UI closed' }));
  }
  if (!webview) return;

  try {
    emitToView('discipline:close', {});
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] emit close failed:`, error);
  }
  try {
    Web.focusView(webview, false);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] focusView(false) failed:`, error);
  }
  try {
    Web.hideView(webview);
  } catch (error) {
    console.error(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] hideView failed:`, error);
  }
}

function generateRequestId(): string {
  return `req_${++requestIdCounter}_${Date.now()}`;
}

export function sendUIAction(type: string, payload: Record<string, unknown>): Promise<ApiResponse> {
  return new Promise((resolve) => {
    const requestId = generateRequestId();
    const action: UIAction = { type, payload, requestId };

    pendingRequests.set(requestId, resolve);
    Events.emitServer('discipline:ui:action', JSON.stringify(action));

    setTimeout(() => {
      if (pendingRequests.has(requestId)) {
        pendingRequests.delete(requestId);
        resolve({ success: false, error: 'Request timeout' });
      }
    }, requestTimeoutMs);
  });
}

export function getCases(filters?: Record<string, unknown>, page: number = 1, pageSize: number = 25) {
  return sendUIAction('cases:list', { filters, page, pageSize });
}

export function getCase(id: string) {
  return sendUIAction('cases:get', { id });
}

export function createCase(data: Record<string, unknown>) {
  return sendUIAction('cases:create', data);
}

export function updateCase(id: string, updates: Record<string, unknown>) {
  return sendUIAction('cases:update', { id, updates });
}

export function assignCase(id: string, assignedTo: string | null) {
  return sendUIAction('cases:assign', { id, assignedTo });
}

export function closeCase(id: string, reason: string) {
  return sendUIAction('cases:close', { id, reason });
}

export function getWitnesses(caseId: string) {
  return sendUIAction('witnesses:list', { caseId });
}

export function submitWitness(data: Record<string, unknown>) {
  return sendUIAction('witnesses:submit', data);
}

export function searchCharacters(query: string) {
  return sendUIAction('characters:search', { query });
}

export function getAuditLog(filters?: Record<string, unknown>, page: number = 1, pageSize: number = 50) {
  return sendUIAction('audit:list', { filters, page, pageSize });
}

export function grantPermission(characterId: string, permission: string, expiresAt?: number, reason?: string) {
  return sendUIAction('permissions:grant', { characterId, permission, expiresAt, reason });
}

export function revokePermission(characterId: string, permission: string) {
  return sendUIAction('permissions:revoke', { characterId, permission });
}

export function assignRole(characterId: string, role: string, expiresAt?: number, reason?: string) {
  return sendUIAction('roles:assign', { characterId, role, expiresAt, reason });
}

export function revokeRole(characterId: string, role: string) {
  return sendUIAction('roles:revoke', { characterId, role });
}

function registerKeybinds(): void {
  Key.bind('F7', () => {
    if (isUIOpen) {
      closeUI();
    } else {
      openUI('dashboard');
    }
  });
}

console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Client script loaded`);