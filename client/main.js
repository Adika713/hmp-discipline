"use strict";
/// <reference path="./arcanemp-client.d.ts" />
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendUIAction = sendUIAction;
exports.getCases = getCases;
exports.getCase = getCase;
exports.createCase = createCase;
exports.updateCase = updateCase;
exports.assignCase = assignCase;
exports.closeCase = closeCase;
exports.getWitnesses = getWitnesses;
exports.submitWitness = submitWitness;
exports.searchCharacters = searchCharacters;
exports.getAuditLog = getAuditLog;
exports.grantPermission = grantPermission;
exports.revokePermission = revokePermission;
exports.assignRole = assignRole;
exports.revokeRole = revokeRole;
const constants_1 = require("../shared/constants");
const DISCIPLINE_URL = "fw://resources/hmp-hogwarts-discipline/ui/index.html";
let webview = null;
let isUIOpen = false;
let pendingRequests = new Map();
let requestIdCounter = 0;
let pageReady = false;
let pendingEmits = [];
function emitToView(event, data) {
    if (!webview)
        return;
    if (pageReady) {
        Web.emit(webview, event, data);
    }
    else {
        pendingEmits.push({ event, data });
    }
}
// Mirrors ui.requestTimeoutMs in config/default.json (default 30000).
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
let requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS;
function loadRequestTimeoutMs() {
    try {
        const req = globalThis.require;
        if (typeof req !== 'function')
            return;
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
            }
            catch {
                // Try the next candidate path.
            }
        }
    }
    catch {
        // Client runtime without fs/require: keep the mirrored config default.
    }
}
function parsePayload(raw) {
    if (raw && typeof raw === 'object')
        return raw;
    try {
        return JSON.parse(String(raw || '{}')) || {};
    }
    catch {
        return {};
    }
}
Events.on('resourceStart', (resourceName) => {
    if (resourceName !== constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME)
        return;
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
        console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Client initialized`);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Client initialization error:`, error);
    }
});
Events.on('resourceStop', (resourceName) => {
    if (resourceName !== constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME)
        return;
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
Events.on('discipline:ui:open', (raw) => {
    const d = parsePayload(raw);
    openUI(d.page || 'dashboard', d.data);
});
Events.on('discipline:ui:close', () => {
    closeUI();
});
Events.on('discipline:ui:toggle', (raw) => {
    if (isUIOpen) {
        closeUI();
    }
    else {
        const d = parsePayload(raw);
        openUI(d.page || 'dashboard', d.data);
    }
});
Events.on('discipline:ui:update', (page, data) => {
    if (webview && isUIOpen) {
        emitToView('discipline:navigate', { page, data });
    }
});
Events.on('discipline:notification', (raw) => {
    const notification = parsePayload(raw);
    if (webview) {
        emitToView('discipline:notification', notification);
    }
});
Events.on('discipline:case:created', (raw) => {
    const caseData = parsePayload(raw);
    if (webview && isUIOpen) {
        emitToView('discipline:caseCreated', caseData);
    }
});
Events.on('discipline:case:updated', (raw) => {
    const caseData = parsePayload(raw);
    if (webview && isUIOpen) {
        emitToView('discipline:caseUpdated', caseData);
    }
});
Events.on('discipline:case:assigned', (raw) => {
    const caseData = parsePayload(raw);
    if (webview && isUIOpen) {
        emitToView('discipline:caseAssigned', caseData);
    }
});
Events.on('discipline:witness:added', (raw) => {
    const witness = parsePayload(raw);
    if (webview && isUIOpen) {
        emitToView('discipline:witnessAdded', witness);
    }
});
Events.on('discipline:permission:changed', (characterId, permissions) => {
    if (webview && isUIOpen) {
        emitToView('discipline:permissionsChanged', { characterId, permissions });
    }
});
Events.on('discipline:ui:response', (raw) => {
    const parsed = parsePayload(raw);
    const requestId = parsed.requestId;
    const response = parsed.response;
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
function handleUIAction(raw) {
    const action = parsePayload(raw);
    Events.emitServer('discipline:ui:action', JSON.stringify(action));
}
function openUI(page, data) {
    if (!webview)
        return;
    isUIOpen = true;
    try {
        Web.showView(webview);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] showView failed:`, error);
    }
    emitToView('discipline:open', { page, data });
    try {
        Web.focusView(webview, true);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] focusView(true) failed:`, error);
    }
}
function closeUI() {
    isUIOpen = false;
    pendingEmits = [];
    if (pendingRequests.size > 0) {
        const resolvers = Array.from(pendingRequests.values());
        pendingRequests.clear();
        resolvers.forEach((resolve) => resolve({ success: false, error: 'UI closed' }));
    }
    if (!webview)
        return;
    try {
        emitToView('discipline:close', {});
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] emit close failed:`, error);
    }
    try {
        Web.focusView(webview, false);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] focusView(false) failed:`, error);
    }
    try {
        Web.hideView(webview);
    }
    catch (error) {
        console.error(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] hideView failed:`, error);
    }
}
function generateRequestId() {
    return `req_${++requestIdCounter}_${Date.now()}`;
}
function sendUIAction(type, payload) {
    return new Promise((resolve) => {
        const requestId = generateRequestId();
        const action = { type, payload, requestId };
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
function getCases(filters, page = 1, pageSize = 25) {
    return sendUIAction('cases:list', { filters, page, pageSize });
}
function getCase(id) {
    return sendUIAction('cases:get', { id });
}
function createCase(data) {
    return sendUIAction('cases:create', data);
}
function updateCase(id, updates) {
    return sendUIAction('cases:update', { id, updates });
}
function assignCase(id, assignedTo) {
    return sendUIAction('cases:assign', { id, assignedTo });
}
function closeCase(id, reason) {
    return sendUIAction('cases:close', { id, reason });
}
function getWitnesses(caseId) {
    return sendUIAction('witnesses:list', { caseId });
}
function submitWitness(data) {
    return sendUIAction('witnesses:submit', data);
}
function searchCharacters(query) {
    return sendUIAction('characters:search', { query });
}
function getAuditLog(filters, page = 1, pageSize = 50) {
    return sendUIAction('audit:list', { filters, page, pageSize });
}
function grantPermission(characterId, permission, expiresAt, reason) {
    return sendUIAction('permissions:grant', { characterId, permission, expiresAt, reason });
}
function revokePermission(characterId, permission) {
    return sendUIAction('permissions:revoke', { characterId, permission });
}
function assignRole(characterId, role, expiresAt, reason) {
    return sendUIAction('roles:assign', { characterId, role, expiresAt, reason });
}
function revokeRole(characterId, role) {
    return sendUIAction('roles:revoke', { characterId, role });
}
function registerKeybinds() {
    Key.bind('F7', () => {
        if (isUIOpen) {
            closeUI();
        }
        else {
            openUI('dashboard');
        }
    });
}
console.log(`[${constants_1.DISCIPLINE_CONSTANTS.RESOURCE_NAME}] Client script loaded`);
//# sourceMappingURL=main.js.map