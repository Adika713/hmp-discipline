"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DISCIPLINE_CONSTANTS = exports.DEFAULT_ADMIN_ROLE_KEYWORDS = void 0;
/**
 * Default admin/owner role words for ecosystem auto-detection
 * (`adminRoleKeywords` config). This is the exact union of the words that
 * were previously hardcoded in adminDiscovery, the academy-ui ecosystem
 * reader (server/main.ts) and the well-known player-group list
 * (shared/utils.ts), so the default behavior is unchanged. Servers may add
 * their own words (e.g. "auror", "miniszter", accentless variants like
 * "igazgato"/"direktor"/"fonok") via config; matching is case-insensitive.
 */
exports.DEFAULT_ADMIN_ROLE_KEYWORDS = [
    'admin', 'administrator', 'administrators', 'owner', 'owners', 'root',
    'superadmin', 'headadmin', 'server-admin', 'serveradmin',
    'founder', 'founders', 'head', 'staff',
    'igazgató', 'tulajdonos', 'tulaj'
];
exports.DISCIPLINE_CONSTANTS = {
    RESOURCE_NAME: 'hmp-hogwarts-discipline',
    VERSION: '1.3.0',
    // Repeat-offender dossier thresholds (derived from case data, no storage):
    // flagged when casesLast30Days >= REPEAT_OFFENDER_MIN_30D OR totalCases >= REPEAT_OFFENDER_MIN_TOTAL.
    REPEAT_OFFENDER_MIN_30D: 3,
    REPEAT_OFFENDER_MIN_TOTAL: 5,
    REPEAT_OFFENDER_WINDOW_DAYS: 30,
    DOSSIER_RECENT_CASES: 3,
    TIMELINE_MAX_ENTRIES: 200,
    EVENTS: {
        // Server -> Client
        UI_OPEN: 'discipline:ui:open',
        UI_CLOSE: 'discipline:ui:close',
        UI_UPDATE: 'discipline:ui:update',
        NOTIFICATION: 'discipline:notification',
        CASE_CREATED: 'discipline:case:created',
        CASE_UPDATED: 'discipline:case:updated',
        CASE_ASSIGNED: 'discipline:case:assigned',
        WITNESS_ADDED: 'discipline:witness:added',
        PERMISSION_CHANGED: 'discipline:permission:changed',
        // Client -> Server
        UI_ACTION: 'discipline:ui:action',
        CASE_CREATE: 'discipline:case:create',
        CASE_UPDATE: 'discipline:case:update',
        CASE_ASSIGN: 'discipline:case:assign',
        CASE_CLOSE: 'discipline:case:close',
        WITNESS_SUBMIT: 'discipline:witness:submit',
        CHARACTER_REGISTER: 'discipline:character:register',
        CHARACTER_LOOKUP: 'discipline:character:lookup',
        PERMISSION_CHECK: 'discipline:permission:check',
        ADMIN_PROVISION: 'discipline:admin:provision',
        // Internal
        PLAYER_CONNECTED: 'playerConnected',
        PLAYER_DISCONNECTED: 'playerDisconnected',
        RESOURCE_START: 'resourceStart',
        RESOURCE_STOP: 'resourceStop'
    },
    PERMISSIONS: {
        // Case permissions
        CASE_CREATE: 'discipline.case.create',
        CASE_READ: 'discipline.case.read',
        CASE_READ_ALL: 'discipline.case.read_all',
        CASE_UPDATE: 'discipline.case.update',
        CASE_UPDATE_OWN: 'discipline.case.update_own',
        CASE_ASSIGN: 'discipline.case.assign',
        CASE_CLOSE: 'discipline.case.close',
        CASE_DELETE: 'discipline.case.delete',
        // Witness permissions
        WITNESS_SUBMIT: 'discipline.witness.submit',
        WITNESS_READ: 'discipline.witness.read',
        WITNESS_READ_ALL: 'discipline.witness.read_all',
        WITNESS_UPDATE: 'discipline.witness.update',
        WITNESS_DELETE: 'discipline.witness.delete',
        // Character permissions
        CHARACTER_REGISTER: 'discipline.character.register',
        CHARACTER_READ: 'discipline.character.read',
        CHARACTER_READ_ALL: 'discipline.character.read_all',
        CHARACTER_UPDATE: 'discipline.character.update',
        CHARACTER_DELETE: 'discipline.character.delete',
        // Permission management
        PERMISSION_GRANT: 'discipline.permission.grant',
        PERMISSION_REVOKE: 'discipline.permission.revoke',
        PERMISSION_VIEW: 'discipline.permission.view',
        // Admin permissions
        ADMIN_PROVISION: 'discipline.admin.provision',
        ADMIN_CONFIG: 'discipline.admin.config',
        ADMIN_AUDIT_READ: 'discipline.admin.audit_read',
        ADMIN_DATABASE: 'discipline.admin.database'
    },
    ROLES: {
        STUDENT: 'student',
        PREFECT: 'prefect',
        PROFESSOR: 'professor',
        HEADMASTER: 'headmaster',
        ADMINISTRATOR: 'administrator'
    },
    ROLE_PERMISSIONS: {
        student: [
            'discipline.case.create',
            'discipline.case.read',
            'discipline.witness.submit',
            'discipline.character.register'
        ],
        prefect: [
            'discipline.case.create',
            'discipline.case.read',
            'discipline.case.read_all',
            'discipline.case.update_own',
            'discipline.case.assign',
            'discipline.witness.submit',
            'discipline.witness.read',
            'discipline.witness.read_all',
            'discipline.character.register',
            'discipline.character.read',
            'discipline.character.read_all'
        ],
        professor: [
            'discipline.case.create',
            'discipline.case.read',
            'discipline.case.read_all',
            'discipline.case.update',
            'discipline.case.update_own',
            'discipline.case.assign',
            'discipline.case.close',
            'discipline.witness.submit',
            'discipline.witness.read',
            'discipline.witness.read_all',
            'discipline.witness.update',
            'discipline.character.register',
            'discipline.character.read',
            'discipline.character.read_all',
            'discipline.character.update',
            'discipline.permission.view'
        ],
        headmaster: [
            'discipline.case.create',
            'discipline.case.read',
            'discipline.case.read_all',
            'discipline.case.update',
            'discipline.case.update_own',
            'discipline.case.assign',
            'discipline.case.close',
            'discipline.case.delete',
            'discipline.witness.submit',
            'discipline.witness.read',
            'discipline.witness.read_all',
            'discipline.witness.update',
            'discipline.witness.delete',
            'discipline.character.register',
            'discipline.character.read',
            'discipline.character.read_all',
            'discipline.character.update',
            'discipline.character.delete',
            'discipline.permission.grant',
            'discipline.permission.revoke',
            'discipline.permission.view',
            'discipline.admin.audit_read'
        ],
        administrator: [
            'discipline.case.create',
            'discipline.case.read',
            'discipline.case.read_all',
            'discipline.case.update',
            'discipline.case.update_own',
            'discipline.case.assign',
            'discipline.case.close',
            'discipline.case.delete',
            'discipline.witness.submit',
            'discipline.witness.read',
            'discipline.witness.read_all',
            'discipline.witness.update',
            'discipline.witness.delete',
            'discipline.character.register',
            'discipline.character.read',
            'discipline.character.read_all',
            'discipline.character.update',
            'discipline.character.delete',
            'discipline.permission.grant',
            'discipline.permission.revoke',
            'discipline.permission.view',
            'discipline.admin.provision',
            'discipline.admin.config',
            'discipline.admin.audit_read',
            'discipline.admin.database'
        ]
    },
    CASE_STATUS: {
        OPEN: 'open',
        UNDER_REVIEW: 'under_review',
        INVESTIGATING: 'investigating',
        HEARING_SCHEDULED: 'hearing_scheduled',
        HEARING_COMPLETE: 'hearing_complete',
        CLOSED: 'closed',
        APPEALED: 'appealed',
        ARCHIVED: 'archived'
    },
    CASE_PRIORITY: {
        LOW: 1,
        NORMAL: 2,
        HIGH: 3,
        CRITICAL: 4,
        EMERGENCY: 5
    },
    CASE_TYPES: {
        ACADEMIC_MISCONDUCT: 'academic_misconduct',
        BEHAVIORAL: 'behavioral',
        CURFEW_VIOLATION: 'curfew_violation',
        FORBIDDEN_MAGIC: 'forbidden_magic',
        HARASSMENT: 'harassment',
        PROPERTY_DAMAGE: 'property_damage',
        RESTRICTED_AREA: 'restricted_area',
        SUBSTANCE: 'substance',
        THEFT: 'theft',
        UNSPECIFIED: 'unspecified',
        OTHER: 'other'
    },
    WITNESS_STATUS: {
        PENDING: 'pending',
        SUBMITTED: 'submitted',
        VERIFIED: 'verified',
        DISPUTED: 'disputed',
        RETRACTED: 'retracted'
    },
    AUDIT_ACTIONS: {
        CASE_CREATED: 'case_created',
        CASE_UPDATED: 'case_updated',
        CASE_ASSIGNED: 'case_assigned',
        CASE_CLOSED: 'case_closed',
        CASE_DELETED: 'case_deleted',
        WITNESS_ADDED: 'witness_added',
        WITNESS_UPDATED: 'witness_updated',
        WITNESS_DELETED: 'witness_deleted',
        CHARACTER_REGISTERED: 'character_registered',
        CHARACTER_UPDATED: 'character_updated',
        CHARACTER_DELETED: 'character_deleted',
        PERMISSION_GRANTED: 'permission_granted',
        PERMISSION_REVOKED: 'permission_revoked',
        ROLE_ASSIGNED: 'role_assigned',
        ROLE_REVOKED: 'role_revoked',
        ADMIN_PROVISIONED: 'admin_provisioned',
        CONFIG_CHANGED: 'config_changed',
        LOGIN: 'login',
        LOGOUT: 'logout',
        UNAUTHORIZED_ACCESS: 'unauthorized_access'
    },
    UI_PAGES: {
        DASHBOARD: 'dashboard',
        CASES: 'cases',
        CASE_DETAIL: 'case_detail',
        CASE_CREATE: 'case_create',
        CASE_EDIT: 'case_edit',
        WITNESSES: 'witnesses',
        WITNESS_CREATE: 'witness_create',
        CHARACTERS: 'characters',
        CHARACTER_DETAIL: 'character_detail',
        PERMISSIONS: 'permissions',
        AUDIT_LOG: 'audit_log',
        SETTINGS: 'settings'
    },
    NOTIFICATION_TYPES: {
        SUCCESS: 'success',
        ERROR: 'error',
        WARNING: 'warning',
        INFO: 'info'
    },
    LIMITS: {
        MAX_CASE_TITLE_LENGTH: 128,
        MAX_CASE_DESCRIPTION_LENGTH: 4096,
        MAX_WITNESS_STATEMENT_LENGTH: 8192,
        MAX_CHARACTER_NAME_LENGTH: 64,
        MAX_CHARACTER_BIO_LENGTH: 2048,
        MAX_AUDIT_DETAIL_LENGTH: 2048,
        DEFAULT_PAGE_SIZE: 25,
        MAX_PAGE_SIZE: 100
    }
};
exports.default = exports.DISCIPLINE_CONSTANTS;
