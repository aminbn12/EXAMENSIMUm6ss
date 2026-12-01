import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import {
  ChangeLogEntry,
  ExamGroup,
  ExamSessionInfo,
  RoomLayout,
  SavedProposal,
  Seat,
  SqliteDbStats,
  Student,
} from '../types';
import { DEFAULT_EXAM_GROUPS, DEFAULT_SESSION_INFO, getSeatBlockId } from './examLogic';

export interface SqliteSnapshot {
  rooms: RoomLayout[];
  proposals: SavedProposal[];
  groups: ExamGroup[];
  students: Student[];
  sessionInfo: ExamSessionInfo;
  dismissedDefaults: string[];
  activeRoomId?: string;
}

const IDB_NAME = 'examensim_sqlite_idb';
const IDB_VERSION = 1;
const IDB_STORE = 'databases';
const IDB_KEY = 'main';
const MAX_LOG_ENTRIES = 200;

const openIdb = (): Promise<IDBDatabase | null> => {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const idbRead = async (): Promise<Uint8Array | null> => {
  const idb = await openIdb();
  if (!idb) return null;
  return new Promise(resolve => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const val = req.result;
        idb.close();
        if (val instanceof Uint8Array) resolve(val);
        else if (val instanceof ArrayBuffer) resolve(new Uint8Array(val));
        else resolve(null);
      };
      req.onerror = () => {
        idb.close();
        resolve(null);
      };
    } catch {
      idb.close();
      resolve(null);
    }
  });
};

const idbWrite = async (bytes: Uint8Array): Promise<void> => {
  const idb = await openIdb();
  if (!idb) return;
  return new Promise(resolve => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
      tx.oncomplete = () => {
        idb.close();
        resolve();
      };
      tx.onerror = () => {
        idb.close();
        resolve();
      };
    } catch {
      idb.close();
      resolve();
    }
  });
};

const formatNow = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const ensureSchema = (db: Database) => {
  db.run(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      show_stage INTEGER NOT NULL DEFAULT 1,
      block_names_json TEXT,
      block_order_json TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seats (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      block_id TEXT NOT NULL DEFAULT 'default',
      row_idx INTEGER NOT NULL,
      col_idx INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      group_id TEXT,
      is_pmr INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_seats_room_id ON seats(room_id);

    CREATE TABLE IF NOT EXISTS exam_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      last_name TEXT NOT NULL,
      first_name TEXT NOT NULL,
      code TEXT,
      group_name TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS proposals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS change_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL
    );
  `);
};

const getMeta = (db: Database, key: string): string | null => {
  const stmt = db.prepare('SELECT value FROM app_meta WHERE key = ?');
  try {
    stmt.bind([key]);
    if (stmt.step()) {
      const row = stmt.get();
      return typeof row[0] === 'string' ? row[0] : null;
    }
    return null;
  } finally {
    stmt.free();
  }
};

const setMeta = (db: Database, key: string, value: string, now: string) => {
  db.run(
    'INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    [key, value, now]
  );
};

const appendChangeLog = (db: Database, action: string, details: string) => {
  db.run('INSERT INTO change_log (created_at, action, details) VALUES (?, ?, ?)', [
    formatNow(),
    action,
    details,
  ]);
  db.run(
    `DELETE FROM change_log WHERE id NOT IN (SELECT id FROM change_log ORDER BY id DESC LIMIT ${MAX_LOG_ENTRIES})`
  );
};

const readChangeLog = (db: Database, limit = 80): ChangeLogEntry[] => {
  const stmt = db.prepare(
    'SELECT id, created_at, action, details FROM change_log ORDER BY id DESC LIMIT ?'
  );
  const rows: ChangeLogEntry[] = [];
  try {
    stmt.bind([limit]);
    while (stmt.step()) {
      const r = stmt.get();
      rows.push({
        id: Number(r[0]),
        createdAt: String(r[1]),
        action: String(r[2]),
        details: String(r[3]),
      });
    }
  } finally {
    stmt.free();
  }
  return rows;
};

const saveSnapshotToDb = (db: Database, snapshot: SqliteSnapshot) => {
  const now = formatNow();
  db.run('BEGIN TRANSACTION');
  try {
    // Rooms & Seats
    db.run('DELETE FROM seats');
    db.run('DELETE FROM rooms');

    const insertRoom = db.prepare(
      'INSERT INTO rooms (id, name, show_stage, block_names_json, block_order_json, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const insertSeat = db.prepare(
      'INSERT INTO seats (id, room_id, block_id, row_idx, col_idx, is_active, is_hidden, group_id, is_pmr) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );

    try {
      snapshot.rooms.forEach((room, rIdx) => {
        insertRoom.run([
          room.id,
          room.name,
          room.showStage === false ? 0 : 1,
          room.blockNames ? JSON.stringify(room.blockNames) : null,
          room.blockOrder ? JSON.stringify(room.blockOrder) : null,
          rIdx,
          now,
        ]);

        room.seats.forEach(seat => {
          insertSeat.run([
            seat.id,
            room.id,
            getSeatBlockId(seat),
            seat.row,
            seat.col,
            seat.isActive ? 1 : 0,
            seat.isHidden ? 1 : 0,
            seat.groupId || null,
            seat.isPmr ? 1 : 0,
          ]);
        });
      });
    } finally {
      insertRoom.free();
      insertSeat.free();
    }

    // Groups
    db.run('DELETE FROM exam_groups');
    const insertGroup = db.prepare(
      'INSERT INTO exam_groups (id, name, color, sort_order) VALUES (?, ?, ?, ?)'
    );
    try {
      snapshot.groups.forEach((g, idx) => {
        insertGroup.run([g.id, g.name, g.color, idx]);
      });
    } finally {
      insertGroup.free();
    }

    // Students
    db.run('DELETE FROM students');
    const insertStudent = db.prepare(
      'INSERT INTO students (id, last_name, first_name, code, group_name, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
    );
    try {
      snapshot.students.forEach((s, idx) => {
        insertStudent.run([s.id, s.lastName, s.firstName, s.code || null, s.group || null, idx]);
      });
    } finally {
      insertStudent.free();
    }

    // Proposals
    db.run('DELETE FROM proposals');
    const insertProposal = db.prepare(
      'INSERT INTO proposals (id, name, timestamp, payload_json, sort_order) VALUES (?, ?, ?, ?, ?)'
    );
    try {
      snapshot.proposals.forEach((p, idx) => {
        insertProposal.run([p.id, p.name, p.timestamp, JSON.stringify(p), idx]);
      });
    } finally {
      insertProposal.free();
    }

    // Meta
    setMeta(db, 'session_info', JSON.stringify(snapshot.sessionInfo), now);
    setMeta(db, 'dismissed_defaults', JSON.stringify(snapshot.dismissedDefaults), now);
    if (snapshot.activeRoomId) {
      setMeta(db, 'active_room_id', snapshot.activeRoomId, now);
    }
    setMeta(db, 'last_saved_at', now, now);

    db.run('COMMIT');
  } catch (err) {
    try {
      db.run('ROLLBACK');
    } catch {}
    throw err;
  }
};

const loadSnapshotFromDb = (db: Database): SqliteSnapshot | null => {
  // Rooms
  const roomsStmt = db.prepare(
    'SELECT id, name, show_stage, block_names_json, block_order_json FROM rooms ORDER BY sort_order ASC'
  );
  const roomsMap = new Map<string, RoomLayout>();
  const rooms: RoomLayout[] = [];
  try {
    while (roomsStmt.step()) {
      const r = roomsStmt.get();
      const room: RoomLayout = {
        id: String(r[0]),
        name: String(r[1]),
        showStage: Number(r[2]) !== 0,
        blockNames: r[3] ? JSON.parse(String(r[3])) : undefined,
        blockOrder: r[4] ? JSON.parse(String(r[4])) : undefined,
        seats: [],
      };
      rooms.push(room);
      roomsMap.set(room.id, room);
    }
  } finally {
    roomsStmt.free();
  }

  if (rooms.length === 0) return null;

  // Seats
  const seatsStmt = db.prepare(
    'SELECT id, room_id, block_id, row_idx, col_idx, is_active, is_hidden, group_id, is_pmr FROM seats ORDER BY rowid ASC'
  );
  try {
    while (seatsStmt.step()) {
      const r = seatsStmt.get();
      const room = roomsMap.get(String(r[1]));
      if (!room) continue;
      const seat: Seat = {
        id: String(r[0]),
        blockId: String(r[2] || 'default'),
        row: Number(r[3]),
        col: Number(r[4]),
        isActive: Number(r[5]) === 1,
        isHidden: Number(r[6]) === 1 ? true : undefined,
        groupId: r[7] ? String(r[7]) : undefined,
        isPmr: Number(r[8]) === 1 ? true : undefined,
      };
      room.seats.push(seat);
    }
  } finally {
    seatsStmt.free();
  }

  // Groups
  const groups: ExamGroup[] = [];
  const groupsStmt = db.prepare('SELECT id, name, color FROM exam_groups ORDER BY sort_order ASC');
  try {
    while (groupsStmt.step()) {
      const r = groupsStmt.get();
      groups.push({ id: String(r[0]), name: String(r[1]), color: String(r[2]) });
    }
  } finally {
    groupsStmt.free();
  }

  // Students
  const students: Student[] = [];
  const studentsStmt = db.prepare(
    'SELECT id, last_name, first_name, code, group_name FROM students ORDER BY sort_order ASC'
  );
  try {
    while (studentsStmt.step()) {
      const r = studentsStmt.get();
      students.push({
        id: String(r[0]),
        lastName: String(r[1]),
        firstName: String(r[2]),
        code: r[3] ? String(r[3]) : undefined,
        group: r[4] ? String(r[4]) : undefined,
      });
    }
  } finally {
    studentsStmt.free();
  }

  // Proposals
  const proposals: SavedProposal[] = [];
  const propsStmt = db.prepare('SELECT payload_json FROM proposals ORDER BY sort_order ASC');
  try {
    while (propsStmt.step()) {
      const r = propsStmt.get();
      try {
        proposals.push(JSON.parse(String(r[0])) as SavedProposal);
      } catch {}
    }
  } finally {
    propsStmt.free();
  }

  // Meta
  let sessionInfo = { ...DEFAULT_SESSION_INFO };
  const rawSession = getMeta(db, 'session_info');
  if (rawSession) {
    try {
      sessionInfo = { ...DEFAULT_SESSION_INFO, ...JSON.parse(rawSession) };
    } catch {}
  }

  let dismissedDefaults: string[] = [];
  const rawDismissed = getMeta(db, 'dismissed_defaults');
  if (rawDismissed) {
    try {
      const parsed = JSON.parse(rawDismissed);
      if (Array.isArray(parsed)) {
        dismissedDefaults = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {}
  }

  const activeRoomId = getMeta(db, 'active_room_id') || undefined;

  return {
    rooms,
    proposals,
    groups: groups.length > 0 ? groups : DEFAULT_EXAM_GROUPS,
    students,
    sessionInfo,
    dismissedDefaults,
    activeRoomId,
  };
};

const queryScalarNumber = (db: Database, sql: string): number => {
  const res = db.exec(sql);
  if (!res.length || !res[0].values.length) return 0;
  return Number(res[0].values[0][0]) || 0;
};

const computeStats = (db: Database, bytesLen?: number): SqliteDbStats => {
  const sizeBytes = bytesLen ?? db.export().byteLength;
  return {
    ready: true,
    sizeBytes,
    roomsCount: queryScalarNumber(db, 'SELECT COUNT(*) FROM rooms'),
    seatsCount: queryScalarNumber(db, 'SELECT COUNT(*) FROM seats WHERE is_hidden = 0'),
    activeSeatsCount: queryScalarNumber(db, 'SELECT COUNT(*) FROM seats WHERE is_active = 1 AND is_hidden = 0'),
    proposalsCount: queryScalarNumber(db, 'SELECT COUNT(*) FROM proposals'),
    studentsCount: queryScalarNumber(db, 'SELECT COUNT(*) FROM students'),
    logsCount: queryScalarNumber(db, 'SELECT COUNT(*) FROM change_log'),
    lastSavedAt: getMeta(db, 'last_saved_at'),
  };
};

const isSqliteHeader = (bytes: Uint8Array): boolean => {
  if (bytes.length < 16) return false;
  const magic = 'SQLite format 3\0';
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic.charCodeAt(i)) return false;
  }
  return true;
};

class SqliteStore {
  private sqlModule: SqlJsStatic | null = null;
  private db: Database | null = null;

  private async loadSqlJs(): Promise<SqlJsStatic> {
    if (this.sqlModule) return this.sqlModule;
    const isBrowser = typeof window !== 'undefined';
    const baseUrl = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

    const loader =
      typeof initSqlJs === 'function'
        ? initSqlJs
        : (initSqlJs as unknown as { default?: typeof initSqlJs }).default;

    if (typeof loader !== 'function') {
      throw new Error('Impossible de charger le module sql.js.');
    }

    this.sqlModule = await loader(
      isBrowser
        ? {
            locateFile: (file: string) =>
              `${normalizedBase}${file.endsWith('.wasm') ? 'sql-wasm-browser.wasm' : file}`,
          }
        : undefined
    );
    return this.sqlModule;
  }

  async init(seedSnapshot: SqliteSnapshot): Promise<{
    snapshot: SqliteSnapshot;
    fromExistingDb: boolean;
    stats: SqliteDbStats;
    logs: ChangeLogEntry[];
  }> {
    const SQL = await this.loadSqlJs();
    const storedBytes = await idbRead();

    if (storedBytes && isSqliteHeader(storedBytes)) {
      try {
        const opened = new SQL.Database(storedBytes);
        ensureSchema(opened);
        const loaded = loadSnapshotFromDb(opened);
        if (loaded) {
          this.db = opened;
          return {
            snapshot: loaded,
            fromExistingDb: true,
            stats: computeStats(opened, storedBytes.byteLength),
            logs: readChangeLog(opened),
          };
        }
        opened.close();
      } catch (err) {
        console.warn('Corrupted IndexedDB SQLite blob, recreating from seed:', err);
      }
    }

    const fresh = new SQL.Database();
    ensureSchema(fresh);
    saveSnapshotToDb(fresh, seedSnapshot);
    appendChangeLog(
      fresh,
      'Initialisation',
      `Base SQLite créée (${seedSnapshot.rooms.length} salles, ${seedSnapshot.proposals.length} configurations)`
    );
    const exported = fresh.export();
    await idbWrite(exported);
    this.db = fresh;

    return {
      snapshot: seedSnapshot,
      fromExistingDb: false,
      stats: computeStats(fresh, exported.byteLength),
      logs: readChangeLog(fresh),
    };
  }

  isReady(): boolean {
    return this.db !== null;
  }

  async persist(
    snapshot: SqliteSnapshot,
    logAction?: string,
    logDetails?: string
  ): Promise<{ stats: SqliteDbStats; logs: ChangeLogEntry[] } | null> {
    if (!this.db) return null;
    saveSnapshotToDb(this.db, snapshot);
    if (logAction) {
      appendChangeLog(this.db, logAction, logDetails || '');
    }
    const bytes = this.db.export();
    await idbWrite(bytes);
    return {
      stats: computeStats(this.db, bytes.byteLength),
      logs: readChangeLog(this.db),
    };
  }

  async clearLogs(): Promise<{ stats: SqliteDbStats; logs: ChangeLogEntry[] } | null> {
    if (!this.db) return null;
    this.db.run('DELETE FROM change_log');
    appendChangeLog(this.db, 'Journal', 'Journal des modifications nettoyé');
    const bytes = this.db.export();
    await idbWrite(bytes);
    return {
      stats: computeStats(this.db, bytes.byteLength),
      logs: readChangeLog(this.db),
    };
  }

  exportDbBytes(): Uint8Array {
    if (!this.db) {
      throw new Error('La base de données SQLite n est pas encore prête.');
    }
    return this.db.export();
  }

  async importDbBytes(bytes: Uint8Array): Promise<{
    snapshot: SqliteSnapshot;
    stats: SqliteDbStats;
    logs: ChangeLogEntry[];
  }> {
    if (!isSqliteHeader(bytes)) {
      throw new Error("Ce fichier n'est pas une base de données SQLite valide (.db / .sqlite).");
    }

    const SQL = await this.loadSqlJs();
    const candidate = new SQL.Database(bytes);
    try {
      ensureSchema(candidate);
      const snapshot = loadSnapshotFromDb(candidate);
      if (!snapshot || snapshot.rooms.length === 0) {
        throw new Error('La base SQLite ne contient aucune salle ExamRoom Planner.');
      }

      appendChangeLog(
        candidate,
        'Import SQLite',
        `Base importée (${snapshot.rooms.length} salles, ${snapshot.proposals.length} configurations)`
      );
      const finalBytes = candidate.export();
      await idbWrite(finalBytes);

      if (this.db) {
        try {
          this.db.close();
        } catch {}
      }
      this.db = candidate;

      return {
        snapshot,
        stats: computeStats(candidate, finalBytes.byteLength),
        logs: readChangeLog(candidate),
      };
    } catch (err) {
      candidate.close();
      throw err;
    }
  }
}

export const sqliteStore = new SqliteStore();
