import { Config, Character, Case, WitnessStatement, PaginatedResponse, ApiResponse, NotificationType } from './types';
export declare function generateId(): string;
export declare function generateCaseNumber(): string;
export declare function now(): number;
export declare function sanitizeString(input: string, maxLength: number): string;
export declare function validateEmail(email: string): boolean;
export declare function hashSecret(secret: string): string;
export declare function verifySecret(secret: string, hash: string): boolean;
export declare function createSuccessResponse<T>(data: T, message?: string): ApiResponse<T>;
export declare function createErrorResponse(error: string): ApiResponse<never>;
export declare function paginate<T>(items: T[], page: number, pageSize: number): PaginatedResponse<T>;
export declare function clamp(value: number, min: number, max: number): number;
export declare function deepClone<T>(obj: T): T;
export declare function omit<T extends Record<string, unknown>, K extends keyof T>(obj: T, keys: K[]): Omit<T, K>;
export declare function pick<T extends Record<string, unknown>, K extends keyof T>(obj: T, keys: K[]): Pick<T, K>;
export declare function sleep(ms: number): Promise<void>;
export declare function retry<T>(fn: () => Promise<T>, retries?: number, delay?: number): Promise<T>;
export declare function formatTimestamp(timestamp: number): string;
export declare function parseTimestamp(timestamp: string | number): number;
export declare function getDefaultConfig(): Config;
export declare function mergeConfig(defaultConfig: Config, userConfig: Partial<Config>): Config;
export declare function createNotification(type: NotificationType, title: string, message: string, duration?: number, action?: {
    label: string;
    callback: string;
}): {
    id: string;
    type: NotificationType;
    title: string;
    message: string;
    duration: number;
    action?: {
        label: string;
        callback: string;
    };
};
export declare function hasPermission(permissions: string[], required: string | string[]): boolean;
export declare function hasRole(roles: string[], required: string | string[]): boolean;
export declare function getRolePermissions(role: string): string[];
export declare function combinePermissions(roles: string[]): string[];
export declare function validateCaseInput(data: Partial<Case>): {
    valid: boolean;
    errors: string[];
};
export declare function validateWitnessInput(data: Partial<WitnessStatement>): {
    valid: boolean;
    errors: string[];
};
export interface CaseParticipantRecord {
    reportedBy?: string | null;
    subjectCharacterId?: string | null;
    assignedTo?: string | null;
}
export declare function collectCaseParticipants(caseRecord: CaseParticipantRecord, witnessCharacterIds?: string[], extraIds?: string[]): string[];
export declare function selectBroadcastRecipients<T>(players: T[], participantIds: string[], getCharacterId: (player: T) => string | null, canRead: (player: T, characterId: string) => boolean): T[];
export declare function validateCharacterInput(data: Partial<Character>): {
    valid: boolean;
    errors: string[];
};
//# sourceMappingURL=utils.d.ts.map