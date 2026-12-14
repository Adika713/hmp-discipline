/// <reference path="./arcanemp-client.d.ts" />

import { DISCIPLINE_CONSTANTS } from '../shared/constants';
import { UINotification, UIAction, ApiResponse } from '../shared/types';

const DISCIPLINE_URL = "fw://resources/hmp-hogwarts-discipline/ui/index.html";
let webview: any = null;
let isUIOpen = false;
let pendingRequests = new Map<string, (response: ApiResponse) => void>();
let requestIdCounter = 0;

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
      visible: true,
      focus: false
    });

    Web.on(webview, 'discipline:ui:action', handleUIAction);
    Web.on(webview, 'discipline:ui:close', closeUI);
    Web.on(webview, 'discipline:ui:ready', () => {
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
  isUIOpen = false;
});

Events.on('discipline:ui:open', (page?: string, data?: Record<string, unknown>) => {
  openUI(page || 'dashboard', data);
});

Events.on('discipline:ui:close', () => {
  closeUI();
});

Events.on('discipline:ui:update', (page: string, data: Record<string, unknown>) => {
  if (webview && isUIOpen) {
    Web.emit(webview, 'discipline:navigate', { page, data });
  }
});

Events.on('discipline:notification', (notification: UINotification) => {
  if (webview) {
    Web.emit(webview, 'discipline:notification', notification);
  }
});

Events.on('discipline:case:created', (caseData: any) => {
  if (webview && isUIOpen) {
    Web.emit(webview, 'discipline:caseCreated', caseData);
  }
});

Events.on('discipline:case:updated', (caseData: any) => {
  if (webview && isUIOpen) {
    Web.emit(webview, 'discipline:caseUpdated', caseData);
  }
});

Events.on('discipline:witness:added', (witness: any) => {
  if (webview && isUIOpen) {
    Web.emit(webview, 'discipline:witnessAdded', witness);
  }
});

Events.on('discipline:permission:changed', (characterId: string, permissions: string[]) => {
  if (webview && isUIOpen) {
    Web.emit(webview, 'discipline:permissionsChanged', { characterId, permissions });
  }
});

Events.on('discipline:ui:response', (requestId: string, response: ApiResponse) => {
  const resolver = pendingRequests.get(requestId);
  if (resolver) {
    pendingRequests.delete(requestId);
    resolver(response);
  }
  // Forward response to webview so UI can resolve its promise
  if (webview) {
    Web.emit(webview, 'discipline:ui:response', { requestId, response });
  }
});

function handleUIAction(action: UIAction): void {
  Events.emit('discipline:ui:action', action);
}

function openUI(page: string, data?: Record<string, unknown>): void {
  if (!webview) return;

  isUIOpen = true;
  Web.emit(webview, 'discipline:open', { page, data });
  Web.focusView(webview, true);
}

function closeUI(): void {
  if (!webview) return;

  isUIOpen = false;
  Web.emit(webview, 'discipline:close', {});
  Web.focusView(webview, false);
}

function generateRequestId(): string {
  return `req_${++requestIdCounter}_${Date.now()}`;
}

export function sendUIAction(type: string, payload: Record<string, unknown>): Promise<ApiResponse> {
  return new Promise((resolve) => {
    const requestId = generateRequestId();
    const action: UIAction = { type, payload, requestId };

    pendingRequests.set(requestId, resolve);
    Events.emit('discipline:ui:action', action);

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
      Events.emit('discipline:ui:open');
    }
  });
}

console.log(`[${DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Client script loaded`);