import { DatabaseManager } from '../database';
import { Case, Evidence, WitnessStatement, AuditLog, PaginatedResponse } from '../../shared/types';
export declare class CaseRepository {
    private db;
    constructor(db?: DatabaseManager);
    create(data: Omit<Case, 'id' | 'caseNumber' | 'createdAt' | 'updatedAt' | 'closedAt' | 'closedBy' | 'closureReason'>): Case;
    private generateCaseNumber;
    findById(id: string): Case | null;
    findByCaseNumber(caseNumber: string): Case | null;
    findAll(filters?: CaseFilters, page?: number, pageSize?: number): PaginatedResponse<Case>;
    update(id: string, updates: Partial<Case>): Case | null;
    close(id: string, closedBy: string, reason: string): Case | null;
    assign(id: string, assignedTo: string | null): Case | null;
    delete(id: string): boolean;
    getEvidence(caseId: string): Evidence[];
    addEvidence(caseId: string, evidence: Omit<Evidence, 'id' | 'caseId' | 'submittedAt' | 'isVerified' | 'verifiedBy' | 'verifiedAt'>[]): Evidence[];
    verifyEvidence(evidenceId: string, verifiedBy: string): boolean;
    private mapRow;
}
export interface CaseFilters {
    status?: string;
    caseType?: string;
    reportedBy?: string;
    assignedTo?: string;
    subjectCharacterId?: string;
    priority?: number;
    fromDate?: number;
    toDate?: number;
    search?: string;
}
export declare class WitnessRepository {
    private db;
    constructor(db?: DatabaseManager);
    create(data: Omit<WitnessStatement, 'id' | 'submittedAt' | 'verifiedAt' | 'verifiedBy' | 'disputedAt' | 'disputedBy' | 'disputeReason' | 'retractedAt' | 'retractedBy'>): WitnessStatement;
    findById(id: string): WitnessStatement | null;
    findByCase(caseId: string): WitnessStatement[];
    findByWitness(witnessCharacterId: string): WitnessStatement[];
    update(id: string, updates: Partial<WitnessStatement>): WitnessStatement | null;
    verify(id: string, verifiedBy: string): WitnessStatement | null;
    dispute(id: string, disputedBy: string, reason: string): WitnessStatement | null;
    retract(id: string, retractedBy: string): WitnessStatement | null;
    delete(id: string): boolean;
    private mapRow;
}
export declare class AuditRepository {
    private db;
    constructor(db?: DatabaseManager);
    log(entry: Omit<AuditLog, 'id' | 'createdAt'>): AuditLog;
    findAll(filters?: AuditFilters, page?: number, pageSize?: number): PaginatedResponse<AuditLog>;
    cleanup(olderThanDays: number): number;
    private mapRow;
}
export interface AuditFilters {
    action?: string;
    actorId?: string;
    targetType?: string;
    targetId?: string;
    fromDate?: number;
    toDate?: number;
}
//# sourceMappingURL=caseRepositories.d.ts.map