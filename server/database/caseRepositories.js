"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditRepository = exports.WitnessRepository = exports.CaseRepository = void 0;
const database_1 = require("../database");
const utils_1 = require("../../shared/utils");
const constants_1 = require("../../shared/constants");
class CaseRepository {
    db;
    constructor(db) {
        this.db = db || (0, database_1.getDatabaseManager)();
    }
    create(data) {
        const validation = (0, utils_1.validateCaseInput)(data);
        if (!validation.valid) {
            throw new Error(`Invalid case data: ${validation.errors.join(', ')}`);
        }
        const db = this.db.getConnection();
        const id = (0, utils_1.generateId)();
        const caseNumber = this.generateCaseNumber(db);
        const timestamp = (0, utils_1.now)();
        const stmt = db.prepare(`
      INSERT INTO cases (id, case_number, title, description, case_type, status, priority, reported_by, assigned_to, subject_character_id, incident_date, incident_location, is_confidential, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
        stmt.run(id, caseNumber, data.title, data.description, data.caseType, data.status || constants_1.DISCIPLINE_CONSTANTS.CASE_STATUS.OPEN, data.priority || constants_1.DISCIPLINE_CONSTANTS.CASE_PRIORITY.NORMAL, data.reportedBy, data.assignedTo, data.subjectCharacterId, data.incidentDate, data.incidentLocation, data.isConfidential ? 1 : 0, timestamp, timestamp);
        const newCase = this.findById(id);
        if (data.evidence && data.evidence.length > 0) {
            this.addEvidence(id, data.evidence);
        }
        return newCase;
    }
    generateCaseNumber(db) {
        const date = new Date();
        const year = date.getFullYear().toString().slice(-2);
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        const count = db.prepare('SELECT COUNT(*) as count FROM cases WHERE case_number LIKE ?').get(`DISC-${year}${month}${day}%`);
        const sequence = (count?.count || 0) + 1;
        return `DISC-${year}${month}${day}-${sequence.toString().padStart(4, '0')}`;
    }
    findById(id) {
        const db = this.db.getConnection();
        const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(id);
        if (!row)
            return null;
        const caseData = this.mapRow(row);
        caseData.evidence = this.getEvidence(id);
        return caseData;
    }
    findByCaseNumber(caseNumber) {
        const db = this.db.getConnection();
        const row = db.prepare('SELECT * FROM cases WHERE case_number = ?').get(caseNumber);
        if (!row)
            return null;
        const caseData = this.mapRow(row);
        caseData.evidence = this.getEvidence(row.id);
        return caseData;
    }
    findAll(filters = {}, page = 1, pageSize = 25) {
        const db = this.db.getConnection();
        let query = 'SELECT * FROM cases WHERE 1=1';
        const params = [];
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
        if (filters.severity) {
            query += ' AND priority = ?';
            params.push(filters.severity);
        }
        let searchConsumedByParticipants = false;
        if (filters.participantIds && filters.participantIds.length) {
            const placeholders = filters.participantIds.map(() => '?').join(', ');
            const participantClause = `(reported_by IN (${placeholders}) OR subject_character_id IN (${placeholders}) OR assigned_to IN (${placeholders}))`;
            if (filters.search) {
                // q semantics: title/description/number match OR participant match.
                const term = `%${filters.search}%`;
                query += ` AND ((title LIKE ? OR description LIKE ? OR case_number LIKE ?) OR ${participantClause})`;
                params.push(term, term, term, ...filters.participantIds, ...filters.participantIds, ...filters.participantIds);
                searchConsumedByParticipants = true;
            }
            else {
                query += ` AND ${participantClause}`;
                params.push(...filters.participantIds, ...filters.participantIds, ...filters.participantIds);
            }
        }
        if (filters.fromDate) {
            query += ' AND created_at >= ?';
            params.push(filters.fromDate);
        }
        if (filters.toDate) {
            query += ' AND created_at <= ?';
            params.push(filters.toDate);
        }
        if (filters.search && !searchConsumedByParticipants) {
            query += ' AND (title LIKE ? OR description LIKE ? OR case_number LIKE ?)';
            const term = `%${filters.search}%`;
            params.push(term, term, term);
        }
        // Fixed whitelist only — no user input is interpolated into ORDER BY.
        const sortOrders = {
            createdAt_desc: 'created_at DESC',
            createdAt_asc: 'created_at ASC',
            updatedAt_desc: 'updated_at DESC',
            severity_desc: 'priority DESC, created_at DESC',
            status: 'status ASC, created_at DESC'
        };
        query += ` ORDER BY ${sortOrders[String(filters.sort ?? '')] || 'priority DESC, created_at DESC'}`;
        const countQuery = query.replace('SELECT *', 'SELECT COUNT(*) as count');
        const total = db.prepare(countQuery).get(...params)?.count || 0;
        query += ' LIMIT ? OFFSET ?';
        params.push(pageSize, (page - 1) * pageSize);
        const rows = db.prepare(query).all(...params);
        const cases = rows.map(row => {
            const c = this.mapRow(row);
            c.evidence = this.getEvidence(c.id);
            return c;
        });
        return (0, utils_1.paginate)(cases, page, pageSize);
    }
    /** Counts per status (all known statuses present, zero-filled). */
    countByStatus() {
        const db = this.db.getConnection();
        const counts = {};
        for (const status of Object.values(constants_1.DISCIPLINE_CONSTANTS.CASE_STATUS))
            counts[status] = 0;
        try {
            const rows = db.prepare('SELECT status, COUNT(*) as count FROM cases GROUP BY status').all();
            for (const row of rows)
                counts[String(row.status)] = Number(row.count || 0);
        }
        catch (_) { }
        return counts;
    }
    /** Repeat-offender dossier aggregates for one subject character (derived, no extra storage). */
    statsForSubject(characterId, windowDays, recentLimit) {
        const db = this.db.getConnection();
        const since = (0, utils_1.now)() - windowDays * 24 * 60 * 60 * 1000;
        const agg = db.prepare(`
      SELECT COUNT(*) as total,
        SUM(CASE WHEN status NOT IN (?, ?) THEN 1 ELSE 0 END) as open_cases
      FROM cases WHERE subject_character_id = ?
    `).get(constants_1.DISCIPLINE_CONSTANTS.CASE_STATUS.CLOSED, constants_1.DISCIPLINE_CONSTANTS.CASE_STATUS.ARCHIVED, characterId);
        const last30 = db.prepare('SELECT COUNT(*) as count FROM cases WHERE subject_character_id = ? AND created_at >= ?')
            .get(characterId, since);
        const last = db.prepare('SELECT MAX(created_at) as last_at FROM cases WHERE subject_character_id = ?')
            .get(characterId);
        const rows = db.prepare('SELECT * FROM cases WHERE subject_character_id = ? ORDER BY created_at DESC LIMIT ?')
            .all(characterId, recentLimit);
        const recent = rows.map(row => {
            const c = this.mapRow(row);
            c.evidence = [];
            return c;
        });
        return {
            totalCases: Number(agg?.total || 0),
            openCases: Number(agg?.open_cases || 0),
            casesLast30Days: Number(last30?.count || 0),
            lastCaseAt: last?.last_at != null ? Number(last.last_at) : null,
            recent
        };
    }
    update(id, updates) {
        const db = this.db.getConnection();
        const existing = this.findById(id);
        if (!existing)
            return null;
        const allowedFields = ['title', 'description', 'caseType', 'status', 'priority', 'assignedTo', 'incidentLocation', 'isConfidential'];
        const setClause = [];
        const params = [];
        for (const field of allowedFields) {
            if (field in updates && updates[field] !== undefined) {
                const dbField = field.replace(/([A-Z])/g, '_$1').toLowerCase();
                setClause.push(`${dbField} = ?`);
                params.push(updates[field]);
            }
        }
        if (setClause.length === 0)
            return existing;
        if (updates.status === constants_1.DISCIPLINE_CONSTANTS.CASE_STATUS.CLOSED && existing.status !== constants_1.DISCIPLINE_CONSTANTS.CASE_STATUS.CLOSED) {
            setClause.push('closed_at = ?', 'closed_by = ?', 'closure_reason = ?');
            params.push((0, utils_1.now)(), updates.closedBy || null, updates.closureReason || null);
        }
        setClause.push('updated_at = ?');
        params.push((0, utils_1.now)());
        params.push(id);
        db.prepare(`UPDATE cases SET ${setClause.join(', ')} WHERE id = ?`).run(...params);
        return this.findById(id);
    }
    close(id, closedBy, reason) {
        return this.update(id, {
            status: constants_1.DISCIPLINE_CONSTANTS.CASE_STATUS.CLOSED,
            closedBy,
            closureReason: reason
        });
    }
    assign(id, assignedTo) {
        return this.update(id, { assignedTo });
    }
    delete(id) {
        const db = this.db.getConnection();
        const result = db.prepare('DELETE FROM cases WHERE id = ?').run(id);
        return result.changes > 0;
    }
    getEvidence(caseId) {
        const db = this.db.getConnection();
        const rows = db.prepare('SELECT * FROM case_evidence WHERE case_id = ? ORDER BY submitted_at').all(caseId);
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
    addEvidence(caseId, evidence) {
        const db = this.db.getConnection();
        const timestamp = (0, utils_1.now)();
        const results = [];
        for (const e of evidence) {
            const id = (0, utils_1.generateId)();
            db.prepare(`
        INSERT INTO case_evidence (id, case_id, type, description, file_url, submitted_by, submitted_at, is_verified)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0)
      `).run(id, caseId, e.type, e.description, e.fileUrl, e.submittedBy, timestamp);
            results.push({ ...e, id, caseId, submittedAt: timestamp, isVerified: false, verifiedBy: null, verifiedAt: null });
        }
        return results;
    }
    verifyEvidence(evidenceId, verifiedBy) {
        const db = this.db.getConnection();
        const result = db.prepare('UPDATE case_evidence SET is_verified = 1, verified_by = ?, verified_at = ? WHERE id = ?').run(verifiedBy, (0, utils_1.now)(), evidenceId);
        return result.changes > 0;
    }
    mapRow(row) {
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
exports.CaseRepository = CaseRepository;
class WitnessRepository {
    db;
    constructor(db) {
        this.db = db || (0, database_1.getDatabaseManager)();
    }
    create(data) {
        const validation = (0, utils_1.validateWitnessInput)(data);
        if (!validation.valid) {
            throw new Error(`Invalid witness data: ${validation.errors.join(', ')}`);
        }
        const db = this.db.getConnection();
        const id = (0, utils_1.generateId)();
        const timestamp = (0, utils_1.now)();
        db.prepare(`
      INSERT INTO witness_statements (id, case_id, witness_character_id, statement, status, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, data.caseId, data.witnessCharacterId, data.statement, data.status || 'pending', timestamp);
        return this.findById(id);
    }
    findById(id) {
        const db = this.db.getConnection();
        const row = db.prepare('SELECT * FROM witness_statements WHERE id = ?').get(id);
        return row ? this.mapRow(row) : null;
    }
    findByCase(caseId) {
        const db = this.db.getConnection();
        const rows = db.prepare('SELECT * FROM witness_statements WHERE case_id = ? ORDER BY submitted_at').all(caseId);
        return rows.map(row => this.mapRow(row));
    }
    findByWitness(witnessCharacterId) {
        const db = this.db.getConnection();
        const rows = db.prepare('SELECT * FROM witness_statements WHERE witness_character_id = ? ORDER BY submitted_at DESC').all(witnessCharacterId);
        return rows.map(row => this.mapRow(row));
    }
    update(id, updates) {
        const db = this.db.getConnection();
        const existing = this.findById(id);
        if (!existing)
            return null;
        const allowedFields = ['statement', 'status'];
        const setClause = [];
        const params = [];
        for (const field of allowedFields) {
            if (field in updates && updates[field] !== undefined) {
                setClause.push(`${field} = ?`);
                params.push(updates[field]);
            }
        }
        if (setClause.length === 0)
            return existing;
        params.push(id);
        db.prepare(`UPDATE witness_statements SET ${setClause.join(', ')} WHERE id = ?`).run(...params);
        return this.findById(id);
    }
    verify(id, verifiedBy) {
        const db = this.db.getConnection();
        db.prepare('UPDATE witness_statements SET status = ?, verified_at = ?, verified_by = ? WHERE id = ?').run('verified', (0, utils_1.now)(), verifiedBy, id);
        return this.findById(id);
    }
    dispute(id, disputedBy, reason) {
        const db = this.db.getConnection();
        db.prepare('UPDATE witness_statements SET status = ?, disputed_at = ?, disputed_by = ?, dispute_reason = ? WHERE id = ?').run('disputed', (0, utils_1.now)(), disputedBy, reason, id);
        return this.findById(id);
    }
    retract(id, retractedBy) {
        const db = this.db.getConnection();
        db.prepare('UPDATE witness_statements SET status = ?, retracted_at = ?, retracted_by = ? WHERE id = ?').run('retracted', (0, utils_1.now)(), retractedBy, id);
        return this.findById(id);
    }
    delete(id) {
        const db = this.db.getConnection();
        const result = db.prepare('DELETE FROM witness_statements WHERE id = ?').run(id);
        return result.changes > 0;
    }
    mapRow(row) {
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
exports.WitnessRepository = WitnessRepository;
class AuditRepository {
    db;
    constructor(db) {
        this.db = db || (0, database_1.getDatabaseManager)();
    }
    log(entry) {
        const db = this.db.getConnection();
        const id = (0, utils_1.generateId)();
        const timestamp = (0, utils_1.now)();
        db.prepare(`
      INSERT INTO audit_log (id, action, actor_id, actor_name, target_type, target_id, target_name, details, ip_address, user_agent, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, entry.action, entry.actorId, entry.actorName, entry.targetType, entry.targetId, entry.targetName, JSON.stringify(entry.details), entry.ipAddress, entry.userAgent, timestamp);
        return { ...entry, id, createdAt: timestamp };
    }
    findAll(filters = {}, page = 1, pageSize = 50) {
        const db = this.db.getConnection();
        let query = 'SELECT * FROM audit_log WHERE 1=1';
        const params = [];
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
        const total = db.prepare(countQuery).get(...params)?.count || 0;
        query += ' LIMIT ? OFFSET ?';
        params.push(pageSize, (page - 1) * pageSize);
        const rows = db.prepare(query).all(...params);
        const logs = rows.map(row => this.mapRow(row));
        return (0, utils_1.paginate)(logs, page, pageSize);
    }
    /**
     * All audit entries belonging to one case, oldest first: direct case
     * entries plus witness entries whose details reference the case.
     */
    findCaseTimeline(caseId, limit = 200) {
        const db = this.db.getConnection();
        const rows = db.prepare(`
      SELECT * FROM audit_log
      WHERE (target_type = 'case' AND target_id = ?)
         OR (target_type = 'witness' AND details LIKE ?)
      ORDER BY created_at ASC, rowid ASC
      LIMIT ?
    `).all(caseId, `%"caseId":"${caseId}"%`, limit);
        return rows.map(row => this.mapRow(row));
    }
    cleanup(olderThanDays) {
        const db = this.db.getConnection();
        const cutoff = (0, utils_1.now)() - (olderThanDays * 24 * 60 * 60 * 1000);
        const result = db.prepare('DELETE FROM audit_log WHERE created_at < ?').run(cutoff);
        return result.changes;
    }
    mapRow(row) {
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
exports.AuditRepository = AuditRepository;
