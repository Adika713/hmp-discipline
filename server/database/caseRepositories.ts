import { DatabaseManager, getDatabaseManager } from '../database';
import { Case, Evidence, WitnessStatement, AuditLog, PaginatedResponse } from '../../shared/types';
import { generateId, now, paginate, validateCaseInput, validateWitnessInput } from '../../shared/utils';
import { DISCIPLINE_CONSTANTS } from '../../shared/constants';

export class CaseRepository {
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
  }

  create(data: Omit<Case, 'id' | 'caseNumber' | 'createdAt' | 'updatedAt' | 'closedAt' | 'closedBy' | 'closureReason'>): Case {
    const validation = validateCaseInput(data);
    if (!validation.valid) {
      throw new Error(`Invalid case data: ${validation.errors.join(', ')}`);
    }

    const db = this.db.getConnection();
    const id = generateId();
    const caseNumber = this.generateCaseNumber(db);
    const timestamp = now();

    const stmt = db.prepare(`
      INSERT INTO cases (id, case_number, title, description, case_type, status, priority, reported_by, assigned_to, subject_character_id, incident_date, incident_location, is_confidential, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      caseNumber,
      data.title,
      data.description,
      data.caseType,
      data.status || DISCIPLINE_CONSTANTS.CASE_STATUS.OPEN,
      data.priority || DISCIPLINE_CONSTANTS.CASE_PRIORITY.NORMAL,
      data.reportedBy,
      data.assignedTo,
      data.subjectCharacterId,
      data.incidentDate,
      data.incidentLocation,
      data.isConfidential ? 1 : 0,
      timestamp,
      timestamp
    );

    const newCase = this.findById(id)!;
    
    if (data.evidence && data.evidence.length > 0) {
      this.addEvidence(id, data.evidence);
    }

    return newCase;
  }

  private generateCaseNumber(db: any): string {
    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    
    const count = db.prepare('SELECT COUNT(*) as count FROM cases WHERE case_number LIKE ?').get(`DISC-${year}${month}${day}%`) as any;
    const sequence = (count?.count || 0) + 1;
    
    return `DISC-${year}${month}${day}-${sequence.toString().padStart(4, '0')}`;
  }

  findById(id: string): Case | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(id) as any;
    if (!row) return null;
    
    const caseData = this.mapRow(row);
    caseData.evidence = this.getEvidence(id);
    return caseData;
  }

  findByCaseNumber(caseNumber: string): Case | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM cases WHERE case_number = ?').get(caseNumber) as any;
    if (!row) return null;
    
    const caseData = this.mapRow(row);
    caseData.evidence = this.getEvidence(row.id);
    return caseData;
  }

  findAll(filters: CaseFilters = {}, page: number = 1, pageSize: number = 25): PaginatedResponse<Case> {
    const db = this.db.getConnection();
    let query = 'SELECT * FROM cases WHERE 1=1';
    const params: any[] = [];

    if (filters.status) {
      query += ' AND status = ?';
      params.push(filters.status);
    }
    if (filters.caseType) {
      query += ' AND case_type = ?';
      params.push(filters.caseType);
    }
    if (filters.reportedBy) {
      query += ' AND reported_by = ?';
      params.push(filters.reportedBy);
    }
    if (filters.assignedTo) {
      query += ' AND assigned_to = ?';
      params.push(filters.assignedTo);
    }
    if (filters.subjectCharacterId) {
      query += ' AND subject_character_id = ?';
      params.push(filters.subjectCharacterId);
    }
    if (filters.priority) {
      query += ' AND priority >= ?';
      params.push(filters.priority);
    }
    if (filters.fromDate) {
      query += ' AND created_at >= ?';
      params.push(filters.fromDate);
    }
    if (filters.toDate) {
      query += ' AND created_at <= ?';
      params.push(filters.toDate);
    }
    if (filters.search) {
      query += ' AND (title LIKE ? OR description LIKE ? OR case_number LIKE ?)';
      const term = `%${filters.search}%`;
      params.push(term, term, term);
    }

    query += ' ORDER BY priority DESC, created_at DESC';

    const countQuery = query.replace('SELECT *', 'SELECT COUNT(*) as count');
    const total = (db.prepare(countQuery).get(...params) as any)?.count || 0;

    query += ' LIMIT ? OFFSET ?';
    params.push(pageSize, (page - 1) * pageSize);

    const rows = db.prepare(query).all(...params) as any[];
    const cases = rows.map(row => {
      const c = this.mapRow(row);
      c.evidence = this.getEvidence(c.id);
      return c;
    });

    return paginate(cases, page, pageSize);
  }

  update(id: string, updates: Partial<Case>): Case | null {
    const db = this.db.getConnection();
    const existing = this.findById(id);
    if (!existing) return null;

    const allowedFields = ['title', 'description', 'caseType', 'status', 'priority', 'assignedTo', 'incidentLocation', 'isConfidential'];
    const setClause: string[] = [];
    const params: any[] = [];

    for (const field of allowedFields) {
      if (field in updates && updates[field as keyof Case] !== undefined) {
        const dbField = field.replace(/([A-Z])/g, '_$1').toLowerCase();
        setClause.push(`${dbField} = ?`);
        params.push(updates[field as keyof Case]);
      }
    }

    if (setClause.length === 0) return existing;

    if (updates.status === DISCIPLINE_CONSTANTS.CASE_STATUS.CLOSED && existing.status !== DISCIPLINE_CONSTANTS.CASE_STATUS.CLOSED) {
      setClause.push('closed_at = ?', 'closed_by = ?', 'closure_reason = ?');
      params.push(now(), updates.closedBy || null, updates.closureReason || null);
    }

    setClause.push('updated_at = ?');
    params.push(now());
    params.push(id);

    db.prepare(`UPDATE cases SET ${setClause.join(', ')} WHERE id = ?`).run(...params);
    return this.findById(id);
  }

  close(id: string, closedBy: string, reason: string): Case | null {
    return this.update(id, {
      status: DISCIPLINE_CONSTANTS.CASE_STATUS.CLOSED,
      closedBy,
      closureReason: reason
    });
  }

  assign(id: string, assignedTo: string | null): Case | null {
    return this.update(id, { assignedTo });
  }

  delete(id: string): boolean {
    const db = this.db.getConnection();
    const result = db.prepare('DELETE FROM cases WHERE id = ?').run(id);
    return result.changes > 0;
  }

  getEvidence(caseId: string): Evidence[] {
    const db = this.db.getConnection();
    const rows = db.prepare('SELECT * FROM case_evidence WHERE case_id = ? ORDER BY submitted_at').all(caseId) as any[];
    return rows.map(row => ({
      id: row.id,
      caseId: row.case_id,
      type: row.type,
      description: row.description,
      fileUrl: row.file_url,
      submittedBy: row.submitted_by,
      submittedAt: row.submitted_at,
      isVerified: row.is_verified === 1,
      verifiedBy: row.verified_by,
      verifiedAt: row.verified_at
    }));
  }

  addEvidence(caseId: string, evidence: Omit<Evidence, 'id' | 'caseId' | 'submittedAt' | 'isVerified' | 'verifiedBy' | 'verifiedAt'>[]): Evidence[] {
    const db = this.db.getConnection();
    const timestamp = now();
    const results: Evidence[] = [];

    for (const e of evidence) {
      const id = generateId();
      db.prepare(`
        INSERT INTO case_evidence (id, case_id, type, description, file_url, submitted_by, submitted_at, is_verified)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0)
      `).run(id, caseId, e.type, e.description, e.fileUrl, e.submittedBy, timestamp);
      
      results.push({ ...e, id, caseId, submittedAt: timestamp, isVerified: false, verifiedBy: null, verifiedAt: null });
    }

    return results;
  }

  verifyEvidence(evidenceId: string, verifiedBy: string): boolean {
    const db = this.db.getConnection();
    const result = db.prepare('UPDATE case_evidence SET is_verified = 1, verified_by = ?, verified_at = ? WHERE id = ?').run(verifiedBy, now(), evidenceId);
    return result.changes > 0;
  }

  private mapRow(row: any): Case {
    return {
      id: row.id,
      caseNumber: row.case_number,
      title: row.title,
      description: row.description,
      caseType: row.case_type,
      status: row.status,
      priority: row.priority,
      reportedBy: row.reported_by,
      assignedTo: row.assigned_to,
      subjectCharacterId: row.subject_character_id,
      incidentDate: row.incident_date,
      incidentLocation: row.incident_location,
      evidence: [],
      tags: [],
      isConfidential: row.is_confidential === 1,
      closedAt: row.closed_at,
      closedBy: row.closed_by,
      closureReason: row.closure_reason,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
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

export class WitnessRepository {
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
  }

  create(data: Omit<WitnessStatement, 'id' | 'submittedAt' | 'verifiedAt' | 'verifiedBy' | 'disputedAt' | 'disputedBy' | 'disputeReason' | 'retractedAt' | 'retractedBy'>): WitnessStatement {
    const validation = validateWitnessInput(data);
    if (!validation.valid) {
      throw new Error(`Invalid witness data: ${validation.errors.join(', ')}`);
    }

    const db = this.db.getConnection();
    const id = generateId();
    const timestamp = now();

    db.prepare(`
      INSERT INTO witness_statements (id, case_id, witness_character_id, statement, status, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, data.caseId, data.witnessCharacterId, data.statement, data.status || 'pending', timestamp);

    return this.findById(id)!;
  }

  findById(id: string): WitnessStatement | null {
    const db = this.db.getConnection();
    const row = db.prepare('SELECT * FROM witness_statements WHERE id = ?').get(id) as any;
    return row ? this.mapRow(row) : null;
  }

  findByCase(caseId: string): WitnessStatement[] {
    const db = this.db.getConnection();
    const rows = db.prepare('SELECT * FROM witness_statements WHERE case_id = ? ORDER BY submitted_at').all(caseId) as any[];
    return rows.map(row => this.mapRow(row));
  }

  findByWitness(witnessCharacterId: string): WitnessStatement[] {
    const db = this.db.getConnection();
    const rows = db.prepare('SELECT * FROM witness_statements WHERE witness_character_id = ? ORDER BY submitted_at DESC').all(witnessCharacterId) as any[];
    return rows.map(row => this.mapRow(row));
  }

  update(id: string, updates: Partial<WitnessStatement>): WitnessStatement | null {
    const db = this.db.getConnection();
    const existing = this.findById(id);
    if (!existing) return null;

    const allowedFields = ['statement', 'status'];
    const setClause: string[] = [];
    const params: any[] = [];

    for (const field of allowedFields) {
      if (field in updates && updates[field as keyof WitnessStatement] !== undefined) {
        setClause.push(`${field} = ?`);
        params.push(updates[field as keyof WitnessStatement]);
      }
    }

    if (setClause.length === 0) return existing;

    params.push(id);
    db.prepare(`UPDATE witness_statements SET ${setClause.join(', ')} WHERE id = ?`).run(...params);
    return this.findById(id);
  }

  verify(id: string, verifiedBy: string): WitnessStatement | null {
    const db = this.db.getConnection();
    db.prepare('UPDATE witness_statements SET status = ?, verified_at = ?, verified_by = ? WHERE id = ?').run('verified', now(), verifiedBy, id);
    return this.findById(id);
  }

  dispute(id: string, disputedBy: string, reason: string): WitnessStatement | null {
    const db = this.db.getConnection();
    db.prepare('UPDATE witness_statements SET status = ?, disputed_at = ?, disputed_by = ?, dispute_reason = ? WHERE id = ?').run('disputed', now(), disputedBy, reason, id);
    return this.findById(id);
  }

  retract(id: string, retractedBy: string): WitnessStatement | null {
    const db = this.db.getConnection();
    db.prepare('UPDATE witness_statements SET status = ?, retracted_at = ?, retracted_by = ? WHERE id = ?').run('retracted', now(), retractedBy, id);
    return this.findById(id);
  }

  delete(id: string): boolean {
    const db = this.db.getConnection();
    const result = db.prepare('DELETE FROM witness_statements WHERE id = ?').run(id);
    return result.changes > 0;
  }

  private mapRow(row: any): WitnessStatement {
    return {
      id: row.id,
      caseId: row.case_id,
      witnessCharacterId: row.witness_character_id,
      statement: row.statement,
      status: row.status,
      submittedAt: row.submitted_at,
      verifiedAt: row.verified_at,
      verifiedBy: row.verified_by,
      disputedAt: row.disputed_at,
      disputedBy: row.disputed_by,
      disputeReason: row.dispute_reason,
      retractedAt: row.retracted_at,
      retractedBy: row.retracted_by
    };
  }
}

export class AuditRepository {
  private db: DatabaseManager;

  constructor(db?: DatabaseManager) {
    this.db = db || getDatabaseManager();
  }

  log(entry: Omit<AuditLog, 'id' | 'createdAt'>): AuditLog {
    const db = this.db.getConnection();
    const id = generateId();
    const timestamp = now();

    db.prepare(`
      INSERT INTO audit_log (id, action, actor_id, actor_name, target_type, target_id, target_name, details, ip_address, user_agent, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      entry.action,
      entry.actorId,
      entry.actorName,
      entry.targetType,
      entry.targetId,
      entry.targetName,
      JSON.stringify(entry.details),
      entry.ipAddress,
      entry.userAgent,
      timestamp
    );

    return { ...entry, id, createdAt: timestamp };
  }

  findAll(filters: AuditFilters = {}, page: number = 1, pageSize: number = 50): PaginatedResponse<AuditLog> {
    const db = this.db.getConnection();
    let query = 'SELECT * FROM audit_log WHERE 1=1';
    const params: any[] = [];

    if (filters.action) {
      query += ' AND action = ?';
      params.push(filters.action);
    }
    if (filters.actorId) {
      query += ' AND actor_id = ?';
      params.push(filters.actorId);
    }
    if (filters.targetType) {
      query += ' AND target_type = ?';
      params.push(filters.targetType);
    }
    if (filters.targetId) {
      query += ' AND target_id = ?';
      params.push(filters.targetId);
    }
    if (filters.fromDate) {
      query += ' AND created_at >= ?';
      params.push(filters.fromDate);
    }
    if (filters.toDate) {
      query += ' AND created_at <= ?';
      params.push(filters.toDate);
    }

    query += ' ORDER BY created_at DESC';

    const countQuery = query.replace('SELECT *', 'SELECT COUNT(*) as count');
    const total = (db.prepare(countQuery).get(...params) as any)?.count || 0;

    query += ' LIMIT ? OFFSET ?';
    params.push(pageSize, (page - 1) * pageSize);

    const rows = db.prepare(query).all(...params) as any[];
    const logs = rows.map(row => this.mapRow(row));

    return paginate(logs, page, pageSize);
  }

  cleanup(olderThanDays: number): number {
    const db = this.db.getConnection();
    const cutoff = now() - (olderThanDays * 24 * 60 * 60 * 1000);
    const result = db.prepare('DELETE FROM audit_log WHERE created_at < ?').run(cutoff);
    return result.changes;
  }

  private mapRow(row: any): AuditLog {
    return {
      id: row.id,
      action: row.action,
      actorId: row.actor_id,
      actorName: row.actor_name,
      targetType: row.target_type,
      targetId: row.target_id,
      targetName: row.target_name,
      details: JSON.parse(row.details || '{}'),
      ipAddress: row.ip_address,
      userAgent: row.user_agent,
      createdAt: row.created_at
    };
  }
}

export interface AuditFilters {
  action?: string;
  actorId?: string;
  targetType?: string;
  targetId?: string;
  fromDate?: number;
  toDate?: number;
}
