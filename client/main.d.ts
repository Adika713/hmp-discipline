import { ApiResponse } from '../shared/types';
export declare function sendUIAction(type: string, payload: Record<string, unknown>): Promise<ApiResponse>;
export declare function getCases(filters?: Record<string, unknown>, page?: number, pageSize?: number): Promise<ApiResponse<unknown>>;
export declare function getCase(id: string): Promise<ApiResponse<unknown>>;
export declare function createCase(data: Record<string, unknown>): Promise<ApiResponse<unknown>>;
export declare function updateCase(id: string, updates: Record<string, unknown>): Promise<ApiResponse<unknown>>;
export declare function assignCase(id: string, assignedTo: string | null): Promise<ApiResponse<unknown>>;
export declare function closeCase(id: string, reason: string): Promise<ApiResponse<unknown>>;
export declare function getWitnesses(caseId: string): Promise<ApiResponse<unknown>>;
export declare function submitWitness(data: Record<string, unknown>): Promise<ApiResponse<unknown>>;
export declare function searchCharacters(query: string): Promise<ApiResponse<unknown>>;
export declare function getAuditLog(filters?: Record<string, unknown>, page?: number, pageSize?: number): Promise<ApiResponse<unknown>>;
export declare function grantPermission(characterId: string, permission: string, expiresAt?: number, reason?: string): Promise<ApiResponse<unknown>>;
export declare function revokePermission(characterId: string, permission: string): Promise<ApiResponse<unknown>>;
export declare function assignRole(characterId: string, role: string, expiresAt?: number, reason?: string): Promise<ApiResponse<unknown>>;
export declare function revokeRole(characterId: string, role: string): Promise<ApiResponse<unknown>>;
//# sourceMappingURL=main.d.ts.map