/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  XCircle,
  FolderOpen,
  Trash2,
  Plus,
  Layout,
  Sun,
  Moon,
  Download,
  Upload,
  Edit3,
  CheckSquare,
  Shuffle,
  Menu,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Settings,
  Search,
  FileText,
  FileDown,
  Undo2,
  Redo2,
  SlidersHorizontal,
  Sparkles,
  Accessibility,
  Save,
  Pencil,
  Database,
  Cloud,
  CloudUpload,
  CloudDownload
} from 'lucide-react';
import { INITIAL_ROOMS } from './constants';
import {
  RoomLayout,
  Seat,
  SavedProposal,
  ProposalRoomSeats,
  ExamGroup,
  ExamSessionInfo,
  Student,
  ChangeLogEntry,
  SqliteDbStats
} from './types';
import DEFAULT_PROPOSALS from './proposals.json';
import {
  AssignmentStrategy,
  DEFAULT_EXAM_GROUPS,
  DEFAULT_SESSION_INFO,
  GroupMixMode,
  RoomPresetType,
  applyGroupMixToRoom,
  applyPresetToRoom,
  assignStudentsToRooms,
  computeSupervisorsCount,
  exportAssignmentsToCsv,
  fillExactSeatsInRoom,
  getSeatBlockId,
  parseStudentsCsv
} from './utils/examLogic';
import { ExamToolsModal, ExamToolsTab, PaintTool } from './components/ExamToolsModal';
import { SqliteModal } from './components/SqliteModal';
import { GitHubSyncModal, LastSyncMeta } from './components/GitHubSyncModal';
import { sqliteStore, SqliteSnapshot } from './utils/sqliteDb';
import {
  GitHubSyncConfig,
  SharedWorkPayload,
  loadGitHubSyncConfig,
  loadSharedWorkFromGitHub,
  publishSharedWorkToGitHub,
  saveGitHubSyncConfig,
} from './utils/githubSync';

const DISMISSED_DEFAULTS_KEY = 'exam_dismissed_defaults';
const DEFAULT_PROPOSAL_IDS = new Set((DEFAULT_PROPOSALS as SavedProposal[]).map(p => p.id));
const MAX_HISTORY = 40;

const safeSetStorage = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`Failed to write localStorage key "${key}":`, err);
  }
};

const isValidRoomSeatsData = (val: unknown): val is ProposalRoomSeats => {
  if (Array.isArray(val)) {
    return val.every(v => typeof v === 'boolean');
  }
  if (val && typeof val === 'object') {
    return Object.values(val as Record<string, unknown>).every(v => typeof v === 'boolean');
  }
  return false;
};

const isValidProposal = (item: unknown): item is SavedProposal => {
  if (!item || typeof item !== 'object') return false;
  const p = item as Record<string, unknown>;
  if (typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.timestamp !== 'string') {
    return false;
  }
  if (!p.roomData || typeof p.roomData !== 'object' || Array.isArray(p.roomData)) {
    return false;
  }
  return Object.values(p.roomData as Record<string, unknown>).every(isValidRoomSeatsData);
};

const countProposalSeats = (proposal: SavedProposal, rooms: RoomLayout[]): number => {
  let count = 0;
  for (const room of rooms) {
    const savedData = proposal.roomData?.[room.id];
    if (!savedData) continue;
    if (Array.isArray(savedData)) {
      room.seats.forEach((seat, index) => {
        if (!seat.isHidden && savedData[index] === true) {
          count++;
        }
      });
    } else {
      room.seats.forEach(seat => {
        if (!seat.isHidden && savedData[seat.id] === true) {
          count++;
        }
      });
    }
  }
  return count;
};

interface FitLayoutContext {
  isPortrait: boolean;
}

// Help component to auto-scale content to fit parent with maximum clarity and space efficiency
const FitContainer = ({
  children,
}: {
  children: (ctx: FitLayoutContext) => React.ReactNode;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [scaledHeight, setScaledHeight] = useState<number | null>(null);

  useEffect(() => {
    let rafId: number | null = null;

    const handleResize = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (!containerRef.current || !contentRef.current) return;

        const container = containerRef.current;
        const content = contentRef.current;

        const padX = window.innerWidth < 768 ? 10 : 20;
        const padY = window.innerWidth < 768 ? 10 : 20;
        const availableWidth = Math.max(container.clientWidth - padX, 1);
        const availableHeight = Math.max(container.clientHeight - padY, 1);

        const nextPortrait = availableHeight > availableWidth * 1.15 && window.innerWidth < 900;
        setIsPortrait(prev => (prev !== nextPortrait ? nextPortrait : prev));

        const contentWidth = content.offsetWidth;
        const contentHeight = content.offsetHeight;

        if (contentWidth <= 0 || contentHeight <= 0) {
          setScale(1);
          setIsOverflowing(false);
          setScaledHeight(null);
          return;
        }

        const scaleX = availableWidth / contentWidth;
        const scaleY = availableHeight / contentHeight;

        // Maximize space usage while keeping rendering crisp (cap upscale at 2.8x)
        let newScale = Math.min(scaleX, scaleY, 2.8);
        let nextOverflow = false;

        if ((nextPortrait || newScale < 0.62) && scaleX > 0.62 && scaleY < scaleX * 0.85) {
          newScale = Math.min(scaleX, 2.4);
          nextOverflow = true;
        }

        const clampedScale = Math.max(newScale, 0.3);
        setScale(prev => (Math.abs(prev - clampedScale) > 0.004 ? clampedScale : prev));
        setIsOverflowing(prev => (prev !== nextOverflow ? nextOverflow : prev));
        setScaledHeight(nextOverflow ? Math.ceil(contentHeight * clampedScale) : null);
      });
    };

    const resizeObserver = new ResizeObserver(handleResize);
    if (containerRef.current) resizeObserver.observe(containerRef.current);
    if (contentRef.current) resizeObserver.observe(contentRef.current);

    window.addEventListener('resize', handleResize);
    handleResize();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`w-full h-full flex justify-center ${
        isOverflowing ? 'overflow-y-auto overflow-x-hidden py-3' : 'items-center overflow-hidden'
      }`}
    >
      <div
        style={
          isOverflowing && scaledHeight !== null
            ? { height: `${scaledHeight}px` }
            : undefined
        }
        className="flex justify-center"
      >
        <div
          ref={contentRef}
          style={{
            transform: `scale(${scale})`,
            transformOrigin: isOverflowing ? 'top center' : 'center center',
            transition: 'transform 0.22s cubic-bezier(0.4, 0, 0.2, 1)',
          }}
          className="w-max inline-block"
        >
          {children({ isPortrait })}
        </div>
      </div>
    </div>
  );
};

// Simple Toast notification component
const Toast = ({ message, type }: { message: string; type: 'success' | 'error' | 'info' }) => {
  const colors = {
    success: 'bg-emerald-600 border-emerald-500',
    error: 'bg-red-600 border-red-500',
    info: 'bg-indigo-600 border-indigo-500',
  };
  return (
    <motion.div
      initial={{ opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 40 }}
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] px-6 py-3 rounded-2xl border text-white text-sm font-bold shadow-2xl ${colors[type]}`}
    >
      {message}
    </motion.div>
  );
};

export default function App() {
  const [rooms, setRooms] = useState<RoomLayout[]>(() => {
    try {
      const saved = localStorage.getItem('exam_rooms_def');
      if (saved) {
        const parsed: RoomLayout[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Normalize legacy seats: strip old bonus seats and ensure blockId is always set
          return parsed.map(r => ({
            ...r,
            seats: (r.seats || [])
              .filter(s => !(s as unknown as { isBonus?: boolean }).isBonus)
              .map(s => ({ ...s, blockId: s.blockId || 'default' }))
          }));
        }
      }
    } catch {}
    return INITIAL_ROOMS;
  });
  const [activeRoomId, setActiveRoomId] = useState<string>(() => rooms[0]?.id || INITIAL_ROOMS[0].id);
  const [isEditMode, setIsEditMode] = useState(false);
  const [proposals, setProposals] = useState<SavedProposal[]>([]);
  const [proposalName, setProposalName] = useState('');
  const [activeProposalName, setActiveProposalName] = useState<string>('');
  const [showSaved, setShowSaved] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const savedTheme = localStorage.getItem('exam_theme');
      if (savedTheme === 'light') return false;
      if (savedTheme === 'dark') return true;
    } catch {}
    return true;
  });
  const [magnifierEnabled, setMagnifierEnabled] = useState(false);
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [isAlternating, setIsAlternating] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth > 1024);
  const [isHeaderVisible, setIsHeaderVisible] = useState(true);
  const [showMobileActions, setShowMobileActions] = useState(false);
  const [showExamTools, setShowExamTools] = useState<false | ExamToolsTab>(false);
  const [showSqliteModal, setShowSqliteModal] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [showPresetsMenu, setShowPresetsMenu] = useState(false);

  // GitHub Cloud Sync state
  const [syncConfig, setSyncConfig] = useState<GitHubSyncConfig>(() => loadGitHubSyncConfig());
  const [isSyncPublishing, setIsSyncPublishing] = useState(false);
  const [isSyncLoading, setIsSyncLoading] = useState(false);
  const [lastSyncMeta, setLastSyncMeta] = useState<LastSyncMeta | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  // SQLite persistence state
  const [dbStats, setDbStats] = useState<SqliteDbStats | null>(null);
  const [dbSaving, setDbSaving] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [dbInitNonce, setDbInitNonce] = useState(0);
  const [changeLogs, setChangeLogs] = useState<ChangeLogEntry[]>([]);
  const [dismissedDefaults, setDismissedDefaults] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(DISMISSED_DEFAULTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {}
    return [];
  });
  const dbReadyRef = useRef(false);
  const skipNextDbPersistRef = useRef(false);
  const dbPersistTimerRef = useRef<number | null>(null);
  const pendingLogRef = useRef<{ action: string; details: string } | null>(null);

  const queueDbLog = useCallback((action: string, details: string) => {
    pendingLogRef.current = { action, details };
  }, []);

  // Undo / Redo history for room layouts
  const [history, setHistory] = useState<{ past: RoomLayout[][]; future: RoomLayout[][] }>({
    past: [],
    future: [],
  });

  // Session info, groups, students & brush paint tool
  const [sessionInfo, setSessionInfo] = useState<ExamSessionInfo>(() => {
    try {
      const saved = localStorage.getItem('exam_session_info');
      if (saved) return { ...DEFAULT_SESSION_INFO, ...JSON.parse(saved) };
    } catch {}
    return DEFAULT_SESSION_INFO;
  });

  const [groups, setGroups] = useState<ExamGroup[]>(() => {
    try {
      const saved = localStorage.getItem('exam_groups');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_EXAM_GROUPS;
  });

  const [students, setStudents] = useState<Student[]>(() => {
    try {
      const saved = localStorage.getItem('exam_students');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [assignmentStrategy, setAssignmentStrategy] = useState<AssignmentStrategy>('alphabetical');
  const [assignmentSeed, setAssignmentSeed] = useState(0);
  const [paintTool, setPaintTool] = useState<PaintTool>({ kind: 'toggle' });

  const toastTimerRef = useRef<number | null>(null);
  const isEditModeRef = useRef(isEditMode);
  isEditModeRef.current = isEditMode;
  const paintToolRef = useRef(paintTool);
  paintToolRef.current = paintTool;
  const roomsRef = useRef(rooms);
  roomsRef.current = rooms;

  type DragPaintState =
    | { roomId: string; mode: 'hide'; targetValue: boolean }
    | { roomId: string; mode: 'active'; targetValue: boolean }
    | { roomId: string; mode: 'pmr'; targetValue: boolean }
    | { roomId: string; mode: 'group'; targetGroupId: string | undefined };

  const dragPaintRef = useRef<DragPaintState | null>(null);

  const commitRooms = useCallback((updater: (prev: RoomLayout[]) => RoomLayout[]) => {
    setRooms(prev => {
      const next = updater(prev);
      if (next === prev) return prev;
      setHistory(h => ({
        past: [...h.past.slice(-(MAX_HISTORY - 1)), prev],
        future: [],
      }));
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setHistory(h => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1];
      const current = roomsRef.current;
      setRooms(previous);
      return {
        past: h.past.slice(0, -1),
        future: [current, ...h.future.slice(0, MAX_HISTORY - 1)],
      };
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistory(h => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      const current = roomsRef.current;
      setRooms(next);
      return {
        past: [...h.past.slice(-(MAX_HISTORY - 1)), current],
        future: h.future.slice(1),
      };
    });
  }, []);

  // Persist sessionInfo, groups, students
  useEffect(() => {
    safeSetStorage('exam_session_info', JSON.stringify(sessionInfo));
  }, [sessionInfo]);

  useEffect(() => {
    safeSetStorage('exam_groups', JSON.stringify(groups));
  }, [groups]);

  useEffect(() => {
    safeSetStorage('exam_students', JSON.stringify(students));
  }, [students]);

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Y, Escape) & mouseup for drag painting
  useEffect(() => {
    const onMouseUp = () => {
      dragPaintRef.current = null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSaved(false);
        setShowExamTools(false);
        setShowSqliteModal(false);
        setShowSyncModal(false);
        setShowPresetsMenu(false);
        setShowMobileActions(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (isInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleUndo, handleRedo]);

  // Compute student-to-seat assignments in real time
  const assignments = useMemo(() => {
    if (students.length === 0) return {};
    void assignmentSeed;
    return assignStudentsToRooms(rooms, students, assignmentStrategy);
  }, [rooms, students, assignmentStrategy, assignmentSeed]);

  const groupColorMap = useMemo(() => {
    const map = new Map<string, ExamGroup>();
    groups.forEach(g => map.set(g.id, g));
    return map;
  }, [groups]);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, type });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Sync theme with document & persist preference
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    safeSetStorage('exam_theme', isDarkMode ? 'dark' : 'light');
  }, [isDarkMode]);

  // Load initial proposals from localStorage + defaults, then boot SQLite (IndexedDB)
  useEffect(() => {
    let cancelled = false;

    let initialProposals: SavedProposal[] = [];
    let initialDismissed: string[] = [];
    try {
      const saved = localStorage.getItem('exam_proposals');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          initialProposals = parsed.filter(isValidProposal);
        }
      }

      const savedDismissed = localStorage.getItem(DISMISSED_DEFAULTS_KEY);
      if (savedDismissed) {
        const parsedDismissed = JSON.parse(savedDismissed);
        if (Array.isArray(parsedDismissed)) {
          initialDismissed = parsedDismissed.filter((x): x is string => typeof x === 'string');
        }
      }

      const dismissedSet = new Set(initialDismissed);
      const existingIds = new Set(initialProposals.map(p => p.id));
      const newFromDefaults = (DEFAULT_PROPOSALS as SavedProposal[]).filter(
        p => !existingIds.has(p.id) && !dismissedSet.has(p.id)
      );

      if (newFromDefaults.length > 0) {
        initialProposals = [...newFromDefaults, ...initialProposals];
        safeSetStorage('exam_proposals', JSON.stringify(initialProposals));
      }
    } catch (err) {
      console.error('Failed to load proposals:', err);
      initialProposals = DEFAULT_PROPOSALS as SavedProposal[];
    }

    setProposals(initialProposals);
    setDismissedDefaults(initialDismissed);

    const seedSnapshot: SqliteSnapshot = {
      rooms: roomsRef.current,
      proposals: initialProposals,
      groups,
      students,
      sessionInfo,
      dismissedDefaults: initialDismissed,
      activeRoomId,
    };

    sqliteStore
      .init(seedSnapshot)
      .then(result => {
        if (cancelled) return;
        if (result.fromExistingDb) {
          skipNextDbPersistRef.current = true;
          const loaded = result.snapshot;
          const dismissedSet = new Set(loaded.dismissedDefaults);
          const existingIds = new Set(loaded.proposals.map(p => p.id));
          const missingDefaults = (DEFAULT_PROPOSALS as SavedProposal[]).filter(
            p => !existingIds.has(p.id) && !dismissedSet.has(p.id)
          );
          const mergedProposals =
            missingDefaults.length > 0 ? [...missingDefaults, ...loaded.proposals] : loaded.proposals;

          setRooms(loaded.rooms);
          setProposals(mergedProposals);
          setGroups(loaded.groups);
          setStudents(loaded.students);
          setSessionInfo(loaded.sessionInfo);
          setDismissedDefaults(loaded.dismissedDefaults);
          if (loaded.activeRoomId && loaded.rooms.some(r => r.id === loaded.activeRoomId)) {
            setActiveRoomId(loaded.activeRoomId);
          }
          safeSetStorage('exam_rooms_def', JSON.stringify(loaded.rooms));
          safeSetStorage('exam_proposals', JSON.stringify(mergedProposals));
          safeSetStorage('exam_groups', JSON.stringify(loaded.groups));
          safeSetStorage('exam_students', JSON.stringify(loaded.students));
          safeSetStorage('exam_session_info', JSON.stringify(loaded.sessionInfo));
          safeSetStorage(DISMISSED_DEFAULTS_KEY, JSON.stringify(loaded.dismissedDefaults));
        }
        setDbStats(result.stats);
        setChangeLogs(result.logs);
        setDbError(null);
        dbReadyRef.current = true;
      })
      .catch(err => {
        console.error('Failed to initialize SQLite database:', err);
        if (!cancelled) {
          setDbError(
            err instanceof Error ? err.message : 'Erreur inconnue lors du chargement de SQLite.'
          );
        }
      });

    return () => {
      cancelled = true;
      if (dbPersistTimerRef.current !== null) {
        window.clearTimeout(dbPersistTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dbInitNonce]);

  const handleRetryDbInit = () => {
    setDbError(null);
    setDbInitNonce(n => n + 1);
  };

  // Debounced auto-save to SQLite (IndexedDB) whenever app state changes
  useEffect(() => {
    if (!dbReadyRef.current) return;
    if (skipNextDbPersistRef.current) {
      skipNextDbPersistRef.current = false;
      return;
    }

    if (dbPersistTimerRef.current !== null) {
      window.clearTimeout(dbPersistTimerRef.current);
    }

    setDbSaving(true);
    const snapshot: SqliteSnapshot = {
      rooms,
      proposals,
      groups,
      students,
      sessionInfo,
      dismissedDefaults,
      activeRoomId,
    };

    dbPersistTimerRef.current = window.setTimeout(async () => {
      dbPersistTimerRef.current = null;
      const log = pendingLogRef.current;
      pendingLogRef.current = null;
      try {
        const res = await sqliteStore.persist(
          snapshot,
          log?.action || 'Mise à jour',
          log?.details ||
            `${rooms.reduce((acc, r) => acc + r.seats.filter(s => s.isActive && !s.isHidden).length, 0)} places actives sur ${rooms.length} salles`
        );
        if (res) {
          setDbStats(res.stats);
          setChangeLogs(res.logs);
        }
      } catch (err) {
        console.error('Failed to persist SQLite database:', err);
      } finally {
        setDbSaving(false);
      }
    }, 450);
  }, [rooms, proposals, groups, students, sessionInfo, dismissedDefaults, activeRoomId]);

  const handleForceSaveDb = async () => {
    if (!sqliteStore.isReady()) return;
    if (dbPersistTimerRef.current !== null) {
      window.clearTimeout(dbPersistTimerRef.current);
      dbPersistTimerRef.current = null;
    }
    setDbSaving(true);
    try {
      const res = await sqliteStore.persist(
        {
          rooms,
          proposals,
          groups,
          students,
          sessionInfo,
          dismissedDefaults,
          activeRoomId,
        },
        'Sauvegarde manuelle',
        `${stats.totalCapacity} places actives · ${proposals.length} configurations`
      );
      if (res) {
        setDbStats(res.stats);
        setChangeLogs(res.logs);
      }
      showToast('Base SQLite enregistrée dans IndexedDB.', 'success');
    } catch (err) {
      console.error('Force save SQLite failed:', err);
      showToast('Erreur lors de la sauvegarde SQLite.', 'error');
    } finally {
      setDbSaving(false);
    }
  };

  const handleExportSqliteDb = async () => {
    try {
      if (dbPersistTimerRef.current !== null) {
        window.clearTimeout(dbPersistTimerRef.current);
        dbPersistTimerRef.current = null;
        await sqliteStore.persist(
          {
            rooms,
            proposals,
            groups,
            students,
            sessionInfo,
            dismissedDefaults,
            activeRoomId,
          },
          'Export SQLite',
          'Téléchargement du fichier .db'
        );
      }
      const bytes = sqliteStore.exportDbBytes();
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/x-sqlite3' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `examensim-${new Date().toISOString().split('T')[0]}.db`;
      link.click();
      URL.revokeObjectURL(url);
      showToast('Fichier SQLite (.db) téléchargé.', 'success');
    } catch (err) {
      console.error('Export SQLite failed:', err);
      showToast("Erreur lors de l'exportation SQLite.", 'error');
    }
  };

  const handleImportSqliteDb = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const res = await sqliteStore.importDbBytes(new Uint8Array(buffer));
      skipNextDbPersistRef.current = true;
      const loaded = res.snapshot;
      setRooms(loaded.rooms);
      setProposals(loaded.proposals);
      setGroups(loaded.groups);
      setStudents(loaded.students);
      setSessionInfo(loaded.sessionInfo);
      setDismissedDefaults(loaded.dismissedDefaults);
      if (loaded.activeRoomId && loaded.rooms.some(r => r.id === loaded.activeRoomId)) {
        setActiveRoomId(loaded.activeRoomId);
      } else if (loaded.rooms[0]) {
        setActiveRoomId(loaded.rooms[0].id);
      }
      safeSetStorage('exam_rooms_def', JSON.stringify(loaded.rooms));
      safeSetStorage('exam_proposals', JSON.stringify(loaded.proposals));
      safeSetStorage('exam_groups', JSON.stringify(loaded.groups));
      safeSetStorage('exam_students', JSON.stringify(loaded.students));
      safeSetStorage('exam_session_info', JSON.stringify(loaded.sessionInfo));
      safeSetStorage(DISMISSED_DEFAULTS_KEY, JSON.stringify(loaded.dismissedDefaults));
      setDbStats(res.stats);
      setChangeLogs(res.logs);
      showToast(`Base SQLite "${file.name}" importée avec succès.`, 'success');
    } catch (err) {
      console.error('Import SQLite failed:', err);
      showToast(
        err instanceof Error ? err.message : "Fichier SQLite invalide ou corrompu.",
        'error'
      );
    }
  };

  const handleClearChangeLogs = async () => {
    const res = await sqliteStore.clearLogs();
    if (res) {
      setDbStats(res.stats);
      setChangeLogs(res.logs);
      showToast('Journal des modifications vidé.', 'info');
    }
  };

  const handleUpdateSyncConfig = (next: GitHubSyncConfig) => {
    setSyncConfig(next);
    saveGitHubSyncConfig(next);
    if (syncError) setSyncError(null);
  };

  const handlePublishToGitHub = async (note?: string) => {
    if (!syncConfig.token.trim()) {
      setShowSyncModal(true);
      showToast('Ajoute ton token GitHub une seule fois pour publier.', 'info');
      return;
    }

    setIsSyncPublishing(true);
    setSyncError(null);
    try {
      const savedAt = new Date().toLocaleString('fr-FR');
      const savedBy = syncConfig.authorName.trim() || 'Équipe Examen';
      const payload: SharedWorkPayload = {
        version: 1,
        savedAt,
        savedBy,
        note,
        activeRoomId,
        rooms,
        proposals,
        groups,
        sessionInfo,
        ...(syncConfig.includeStudents ? { students } : {}),
      };

      await publishSharedWorkToGitHub(syncConfig, payload);
      setLastSyncMeta({
        savedAt,
        savedBy,
        note,
        activeSeats: stats.totalCapacity,
        roomsCount: rooms.length,
      });
      queueDbLog('Sync GitHub', `Publication par ${savedBy}${note ? ` (${note})` : ''}`);
      showToast('Travail publié sur GitHub ! Les autres navigateurs peuvent maintenant le charger.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de la publication sur GitHub.';
      setSyncError(msg);
      showToast(msg, 'error');
      setShowSyncModal(true);
    } finally {
      setIsSyncPublishing(false);
    }
  };

  const handleLoadFromGitHub = async () => {
    setIsSyncLoading(true);
    setSyncError(null);
    try {
      const { payload } = await loadSharedWorkFromGitHub(syncConfig);
      const normalizedRooms = payload.rooms.map(r => ({
        ...r,
        seats: (r.seats || []).map(s => ({ ...s, blockId: s.blockId || 'default' })),
      }));

      queueDbLog('Sync GitHub', `Chargement du travail de ${payload.savedBy} (${payload.savedAt})`);
      commitRooms(() => normalizedRooms);
      if (Array.isArray(payload.proposals)) {
        saveProposals(payload.proposals);
      }
      if (Array.isArray(payload.groups) && payload.groups.length > 0) {
        setGroups(payload.groups);
      }
      if (payload.sessionInfo) {
        setSessionInfo(prev => ({ ...prev, ...payload.sessionInfo }));
      }
      if (Array.isArray(payload.students)) {
        setStudents(payload.students);
      }
      if (payload.activeRoomId && normalizedRooms.some(r => r.id === payload.activeRoomId)) {
        setActiveRoomId(payload.activeRoomId);
      } else if (normalizedRooms[0]) {
        setActiveRoomId(normalizedRooms[0].id);
      }

      const activeSeats = normalizedRooms.reduce(
        (acc, r) => acc + r.seats.filter(s => s.isActive && !s.isHidden).length,
        0
      );
      setLastSyncMeta({
        savedAt: payload.savedAt,
        savedBy: payload.savedBy,
        note: payload.note,
        activeSeats,
        roomsCount: normalizedRooms.length,
      });
      setShowSyncModal(false);
      showToast(`Travail chargé (${payload.savedBy} · ${payload.savedAt}).`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors du chargement depuis GitHub.';
      setSyncError(msg);
      showToast(msg, 'error');
      setShowSyncModal(true);
    } finally {
      setIsSyncLoading(false);
    }
  };

  // Save room definitions on change
  useEffect(() => {
    safeSetStorage('exam_rooms_def', JSON.stringify(rooms));
  }, [rooms]);

  const saveProposals = (newProposals: SavedProposal[]) => {
    setProposals(newProposals);
    safeSetStorage('exam_proposals', JSON.stringify(newProposals));
  };

  const applyPaintToSeat = (seat: Seat, state: DragPaintState): Seat => {
    if (state.mode === 'hide') {
      return seat.isHidden === state.targetValue ? seat : { ...seat, isHidden: state.targetValue };
    }
    if (state.mode === 'active') {
      return seat.isActive === state.targetValue ? seat : { ...seat, isActive: state.targetValue };
    }
    if (state.mode === 'pmr') {
      if (state.targetValue) {
        return { ...seat, isActive: true, isPmr: true };
      }
      return seat.isPmr ? { ...seat, isPmr: false } : seat;
    }
    // group paint
    if (state.targetGroupId) {
      return { ...seat, isActive: true, groupId: state.targetGroupId };
    }
    return seat.groupId ? { ...seat, groupId: undefined } : seat;
  };

  const handleSeatMouseDown = useCallback((roomId: string, seat: Seat) => {
    const editMode = isEditModeRef.current;
    const tool = paintToolRef.current;

    let dragState: DragPaintState;
    if (editMode) {
      dragState = { roomId, mode: 'hide', targetValue: !seat.isHidden };
    } else if (tool.kind === 'pmr') {
      dragState = { roomId, mode: 'pmr', targetValue: !seat.isPmr };
    } else if (tool.kind === 'group') {
      const nextGroupId = seat.isActive && seat.groupId === tool.groupId ? undefined : tool.groupId;
      dragState = { roomId, mode: 'group', targetGroupId: nextGroupId };
    } else {
      dragState = { roomId, mode: 'active', targetValue: !seat.isActive };
    }

    dragPaintRef.current = dragState;
    commitRooms(prevRooms =>
      prevRooms.map(room => {
        if (room.id !== roomId) return room;
        return {
          ...room,
          seats: room.seats.map(s => (s.id === seat.id ? applyPaintToSeat(s, dragState) : s)),
        };
      })
    );
  }, [commitRooms]);

  const handleSeatMouseEnter = useCallback((roomId: string, seatId: string) => {
    const dragState = dragPaintRef.current;
    if (!dragState || dragState.roomId !== roomId) return;

    setRooms(prevRooms =>
      prevRooms.map(room => {
        if (room.id !== roomId) return room;
        return {
          ...room,
          seats: room.seats.map(s => (s.id === seatId ? applyPaintToSeat(s, dragState) : s)),
        };
      })
    );
  }, []);

  const toggleRow = (roomId: string, blockId: string, row: number) => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const blockSeats = room.seats
        .filter(s => getSeatBlockId(s) === blockId && s.row === row && !s.isHidden)
        .sort((a, b) => a.col - b.col);

      if (blockSeats.length === 0) return room;

      if (isAlternating) {
        const alreadyPattern1 = blockSeats.every((s, i) => s.isActive === (i % 2 === 0));
        const seatIdxMap = new Map<string, number>(blockSeats.map((s, idx) => [s.id, idx]));
        return {
          ...room,
          seats: room.seats.map(seat => {
            const idx = seatIdxMap.get(seat.id);
            if (idx !== undefined) {
              return { ...seat, isActive: alreadyPattern1 ? (idx % 2 !== 0) : (idx % 2 === 0) };
            }
            return seat;
          })
        };
      }

      const allActive = blockSeats.every(s => s.isActive);
      return {
        ...room,
        seats: room.seats.map(seat => {
          if (getSeatBlockId(seat) === blockId && seat.row === row && !seat.isHidden) {
            return { ...seat, isActive: !allActive };
          }
          return seat;
        })
      };
    }));
  };

  const toggleCol = (roomId: string, blockId: string, col: number) => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const blockSeats = room.seats
        .filter(s => getSeatBlockId(s) === blockId && s.col === col && !s.isHidden)
        .sort((a, b) => a.row - b.row);

      if (blockSeats.length === 0) return room;

      if (isAlternating) {
        const alreadyPattern1 = blockSeats.every((s, i) => s.isActive === (i % 2 === 0));
        const seatIdxMap = new Map<string, number>(blockSeats.map((s, idx) => [s.id, idx]));
        return {
          ...room,
          seats: room.seats.map(seat => {
            const idx = seatIdxMap.get(seat.id);
            if (idx !== undefined) {
              return { ...seat, isActive: alreadyPattern1 ? (idx % 2 !== 0) : (idx % 2 === 0) };
            }
            return seat;
          })
        };
      }

      const allActive = blockSeats.every(s => s.isActive);
      return {
        ...room,
        seats: room.seats.map(seat => {
          if (getSeatBlockId(seat) === blockId && seat.col === col && !seat.isHidden) {
            return { ...seat, isActive: !allActive };
          }
          return seat;
        })
      };
    }));
  };

  const setAllSeats = (roomId: string, isActive: boolean) => {
    if (!isActive) {
      const targetRoom = rooms.find(r => r.id === roomId);
      const activeCount = targetRoom?.seats.filter(s => s.isActive && !s.isHidden).length || 0;
      if (activeCount > 0 && !window.confirm(`Désactiver toutes les ${activeCount} places de "${targetRoom?.name}" ?`)) {
        return;
      }
    }
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      return {
        ...room,
        seats: room.seats.map(seat => ({ ...seat, isActive }))
      };
    }));
  };

  const handleApplyPreset = (roomId: string, preset: RoomPresetType) => {
    commitRooms(prevRooms => prevRooms.map(room => (room.id === roomId ? applyPresetToRoom(room, preset) : room)));
    setShowPresetsMenu(false);
    const labels: Record<RoomPresetType, string> = {
      checkerboard: 'Quinconce (Damier)',
      'checkerboard-alt': 'Quinconce inversé',
      'alt-cols': '1 colonne sur 2',
      'alt-rows': '1 rangée sur 2',
    };
    showToast(`Disposition "${labels[preset]}" appliquée.`, 'info');
  };

  const handleFillExactCount = (roomId: string) => {
    const room = rooms.find(r => r.id === roomId);
    if (!room) return;
    const maxSeats = room.seats.filter(s => !s.isHidden).length;
    const raw = window.prompt(`Nombre exact de places à activer dans "${room.name}" (max ${maxSeats}) :`, String(Math.min(50, maxSeats)));
    if (raw === null) return;
    const n = parseInt(raw, 10);
    if (Number.isNaN(n) || n < 0) {
      showToast('Nombre invalide.', 'error');
      return;
    }
    const spaced = window.confirm('Espacer les places en quinconce en priorité ?\n(OK = Espacé anti-triche, Annuler = Contigu)');
    commitRooms(prevRooms => prevRooms.map(r => (r.id === roomId ? fillExactSeatsInRoom(r, n, spaced) : r)));
    setShowPresetsMenu(false);
    showToast(`${Math.min(n, maxSeats)} place(s) activée(s) dans "${room.name}".`, 'success');
  };

  const handleApplyGroupMix = (groupIds: string[], mode: GroupMixMode, scope: 'active' | 'all') => {
    if (groupIds.length === 0) return;
    commitRooms(prevRooms =>
      prevRooms.map(room => {
        if (scope === 'active' && room.id !== activeRoomId) return room;
        return applyGroupMixToRoom(room, groupIds, mode);
      })
    );
    showToast(
      scope === 'all'
        ? 'Brassage anti-triche appliqué à toutes les salles.'
        : `Brassage anti-triche appliqué à "${activeRoom?.name}".`,
      'success'
    );
  };

  const handleClearSeatGroups = (scope: 'active' | 'all') => {
    commitRooms(prevRooms =>
      prevRooms.map(room => {
        if (scope === 'active' && room.id !== activeRoomId) return room;
        return {
          ...room,
          seats: room.seats.map(s => (s.groupId ? { ...s, groupId: undefined } : s)),
        };
      })
    );
    showToast('Couleurs de groupes effacées.', 'info');
  };

  const addBlock = (roomId: string) => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const newBlockId = `bloc${Date.now()}`;
      const newSeats: Seat[] = [];
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          newSeats.push({
            id: `${room.id}-${newBlockId}-${r}-${c}`,
            row: r,
            col: c,
            isActive: true,
            blockId: newBlockId
          });
        }
      }
      const nextOrder = room.blockOrder ? [...room.blockOrder, newBlockId] : undefined;
      return { ...room, seats: [...room.seats, ...newSeats], blockOrder: nextOrder };
    }));
  };

  const removeBlock = (roomId: string, blockId: string) => {
    if (!window.confirm("Supprimer ce bloc entier ?")) return;
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const nextBlockNames = room.blockNames ? { ...room.blockNames } : undefined;
      if (nextBlockNames) delete nextBlockNames[blockId];
      const nextBlockOrder = room.blockOrder?.filter(id => id !== blockId);
      return {
        ...room,
        seats: room.seats.filter(s => getSeatBlockId(s) !== blockId),
        blockNames: nextBlockNames,
        blockOrder: nextBlockOrder
      };
    }));
  };

  const rotateBlock = (roomId: string, blockId: string) => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const blockSeats = room.seats.filter(s => getSeatBlockId(s) === blockId);
      if (blockSeats.length === 0) return room;

      const maxRow = Math.max(...blockSeats.map(s => s.row));

      return {
        ...room,
        seats: room.seats.map(seat => {
          if (getSeatBlockId(seat) === blockId) {
            return {
              ...seat,
              row: seat.col,
              col: maxRow - seat.row
            };
          }
          return seat;
        })
      };
    }));
  };

  const updateBlockName = (roomId: string, blockId: string, newName: string) => {
    setRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      return {
        ...room,
        blockNames: {
          ...(room.blockNames || {}),
          [blockId]: newName
        }
      };
    }));
  };

  const moveBlock = (roomId: string, blockId: string, direction: 'left' | 'right') => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;

      const currentBlocks = new Set(room.seats.map(getSeatBlockId));
      const baseOrder = room.blockOrder
        ? room.blockOrder.filter(b => currentBlocks.has(b))
        : Array.from(currentBlocks).sort();
      const order = [...baseOrder];

      currentBlocks.forEach(b => {
        if (!order.includes(b)) order.push(b);
      });

      const currentIndex = order.indexOf(blockId);
      if (currentIndex === -1) return room;

      if (direction === 'left' && currentIndex > 0) {
        const newOrder = [...order];
        [newOrder[currentIndex - 1], newOrder[currentIndex]] = [newOrder[currentIndex], newOrder[currentIndex - 1]];
        return { ...room, blockOrder: newOrder };
      }

      if (direction === 'right' && currentIndex < order.length - 1) {
        const newOrder = [...order];
        [newOrder[currentIndex], newOrder[currentIndex + 1]] = [newOrder[currentIndex + 1], newOrder[currentIndex]];
        return { ...room, blockOrder: newOrder };
      }

      return room;
    }));
  };

  const addRow = (roomId: string, blockId: string) => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const blockSeats = room.seats.filter(s => getSeatBlockId(s) === blockId);
      const cols = blockSeats.length > 0 ? Math.max(...blockSeats.map(s => s.col)) + 1 : 4;
      const newRowIdx = blockSeats.length > 0 ? Math.max(...blockSeats.map(s => s.row)) + 1 : 0;

      const stamp = Date.now();
      const newSeats: Seat[] = [];
      for (let c = 0; c < cols; c++) {
        newSeats.push({
          id: `${room.id}-${blockId}-${newRowIdx}-${c}-${stamp}`,
          row: newRowIdx,
          col: c,
          isActive: true,
          blockId
        });
      }
      return { ...room, seats: [...room.seats, ...newSeats] };
    }));
  };

  const removeRow = (roomId: string, blockId: string) => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const blockSeats = room.seats.filter(s => getSeatBlockId(s) === blockId);
      if (blockSeats.length === 0) return room;
      const maxRow = Math.max(...blockSeats.map(s => s.row));
      if (maxRow < 0) return room;
      return { ...room, seats: room.seats.filter(s => !(getSeatBlockId(s) === blockId && s.row === maxRow)) };
    }));
  };

  const addCol = (roomId: string, blockId: string) => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const blockSeats = room.seats.filter(s => getSeatBlockId(s) === blockId);
      const rows = blockSeats.length > 0 ? Math.max(...blockSeats.map(s => s.row)) + 1 : 4;
      const newColIdx = blockSeats.length > 0 ? Math.max(...blockSeats.map(s => s.col)) + 1 : 0;

      const stamp = Date.now();
      const newSeats: Seat[] = [];
      for (let r = 0; r < rows; r++) {
        newSeats.push({
          id: `${room.id}-${blockId}-${r}-${newColIdx}-${stamp}`,
          row: r,
          col: newColIdx,
          isActive: true,
          blockId
        });
      }
      return { ...room, seats: [...room.seats, ...newSeats] };
    }));
  };

  const removeCol = (roomId: string, blockId: string) => {
    commitRooms(prevRooms => prevRooms.map(room => {
      if (room.id !== roomId) return room;
      const blockSeats = room.seats.filter(s => getSeatBlockId(s) === blockId);
      if (blockSeats.length === 0) return room;
      const maxCol = Math.max(...blockSeats.map(s => s.col));
      if (maxCol < 0) return room;
      return { ...room, seats: room.seats.filter(s => !(getSeatBlockId(s) === blockId && s.col === maxCol)) };
    }));
  };

  const addRoom = () => {
    const newRoomName = window.prompt("Nom de la nouvelle salle :");
    if (!newRoomName?.trim()) return;
    const newRoomId = `room-${Date.now()}`;
    const newRoom: RoomLayout = {
      id: newRoomId,
      name: newRoomName.trim(),
      seats: []
    };
    commitRooms(prev => [...prev, newRoom]);
    setActiveRoomId(newRoomId);
    setIsEditMode(true);
  };

  const renameRoom = (roomId: string) => {
    const target = rooms.find(r => r.id === roomId);
    if (!target) return;
    const nextName = window.prompt('Nouveau nom de la salle :', target.name);
    if (!nextName?.trim() || nextName.trim() === target.name) return;
    commitRooms(prev => prev.map(r => (r.id === roomId ? { ...r, name: nextName.trim() } : r)));
    showToast(`Salle renommée en "${nextName.trim()}".`, 'success');
  };

  const resetDefaultRooms = () => {
    if (!window.confirm('Réinitialiser toutes les salles à leur géométrie par défaut ? Vos modifications de structure seront perdues.')) {
      return;
    }
    commitRooms(() => INITIAL_ROOMS.map(r => ({ ...r, seats: r.seats.map(s => ({ ...s })) })));
    setActiveRoomId(INITIAL_ROOMS[0].id);
    showToast('Salles réinitialisées aux valeurs par défaut.', 'info');
  };

  const removeRoom = (roomId: string) => {
    if (rooms.length <= 1) return;
    if (!window.confirm("Supprimer cette salle ?")) return;
    const remaining = rooms.filter(r => r.id !== roomId);
    commitRooms(() => remaining);
    if (activeRoomId === roomId) {
      setActiveRoomId(remaining[0]?.id || '');
    }
  };

  const activeRoom = useMemo(() =>
    rooms.find(r => r.id === activeRoomId) || rooms[0],
    [rooms, activeRoomId]
  );

  const stats = useMemo(() => {
    const roomStats = rooms.map(room => {
      const active = room.seats.filter(s => s.isActive && !s.isHidden).length;
      return {
        id: room.id,
        name: room.name,
        total: room.seats.filter(s => !s.isHidden).length,
        active,
        supervisors: computeSupervisorsCount(
          active,
          sessionInfo.supervisorRatio,
          sessionInfo.minSupervisors
        ),
      };
    });

    const totalCapacity = roomStats.reduce((acc, curr) => acc + curr.active, 0);
    const totalPossible = roomStats.reduce((acc, curr) => acc + curr.total, 0);
    const totalSupervisors = roomStats.reduce((acc, curr) => acc + curr.supervisors, 0);

    return { roomStats, totalCapacity, totalPossible, totalSupervisors };
  }, [rooms, sessionInfo.supervisorRatio, sessionInfo.minSupervisors]);

  const buildProposalPayload = (id: string, name: string): SavedProposal => {
    const roomData: Record<string, ProposalRoomSeats> = {};
    const seatGroups: Record<string, Record<string, string>> = {};
    const seatPmr: Record<string, Record<string, boolean>> = {};

    rooms.forEach(room => {
      const seatMap: Record<string, boolean> = {};
      const gMap: Record<string, string> = {};
      const pMap: Record<string, boolean> = {};
      room.seats.forEach(s => {
        seatMap[s.id] = s.isActive;
        if (s.groupId) gMap[s.id] = s.groupId;
        if (s.isPmr) pMap[s.id] = true;
      });
      roomData[room.id] = seatMap;
      if (Object.keys(gMap).length > 0) seatGroups[room.id] = gMap;
      if (Object.keys(pMap).length > 0) seatPmr[room.id] = pMap;
    });

    return {
      id,
      name,
      timestamp: new Date().toLocaleString(),
      roomData,
      seatGroups: Object.keys(seatGroups).length > 0 ? seatGroups : undefined,
      seatPmr: Object.keys(seatPmr).length > 0 ? seatPmr : undefined,
      groups,
      sessionInfo,
    };
  };

  const handleSaveProposal = () => {
    const trimmedName = proposalName.trim();
    if (!trimmedName) return;

    const newProposal = buildProposalPayload(Date.now().toString(), trimmedName);
    queueDbLog('Proposition', `Sauvegarde "${trimmedName}"`);
    saveProposals([newProposal, ...proposals]);
    setActiveProposalName(trimmedName);
    setProposalName('');
    showToast(`Proposition "${trimmedName}" enregistrée.`, 'success');
  };

  const updateExistingProposal = (id: string) => {
    const existing = proposals.find(p => p.id === id);
    if (!existing) return;
    if (!window.confirm(`Mettre à jour "${existing.name}" avec le planning actuel ?`)) return;
    const updated = buildProposalPayload(existing.id, existing.name);
    queueDbLog('Proposition', `Mise à jour "${existing.name}"`);
    saveProposals(proposals.map(p => (p.id === id ? updated : p)));
    setActiveProposalName(existing.name);
    showToast(`Proposition "${existing.name}" mise à jour.`, 'success');
  };

  const renameProposal = (id: string) => {
    const existing = proposals.find(p => p.id === id);
    if (!existing) return;
    const nextName = window.prompt('Nouveau nom de la proposition :', existing.name);
    if (!nextName?.trim() || nextName.trim() === existing.name) return;
    queueDbLog('Proposition', `Renommage "${existing.name}" -> "${nextName.trim()}"`);
    saveProposals(proposals.map(p => (p.id === id ? { ...p, name: nextName.trim() } : p)));
    if (activeProposalName === existing.name) setActiveProposalName(nextName.trim());
    showToast(`Proposition renommée en "${nextName.trim()}".`, 'success');
  };

  const loadProposal = (proposal: SavedProposal) => {
    queueDbLog('Chargement', `Application de "${proposal.name}"`);
    commitRooms(prevRooms => prevRooms.map(room => {
      const savedData = proposal.roomData[room.id];
      const savedGroups = proposal.seatGroups?.[room.id];
      const savedPmr = proposal.seatPmr?.[room.id];
      if (!savedData) return room;

      if (Array.isArray(savedData)) {
        return {
          ...room,
          seats: room.seats.map((seat, index) => ({
            ...seat,
            isActive: savedData[index] ?? seat.isActive,
            groupId: savedGroups?.[seat.id],
            isPmr: savedPmr?.[seat.id] || false,
          }))
        };
      }
      return {
        ...room,
        seats: room.seats.map(seat => ({
          ...seat,
          isActive: savedData[seat.id] ?? seat.isActive,
          groupId: savedGroups?.[seat.id],
          isPmr: savedPmr?.[seat.id] || false,
        }))
      };
    }));
    if (proposal.groups && proposal.groups.length > 0) {
      setGroups(proposal.groups);
    }
    if (proposal.sessionInfo) {
      setSessionInfo(prev => ({ ...prev, ...proposal.sessionInfo }));
    }
    setActiveProposalName(proposal.name);
    setShowSaved(false);
    showToast(`Proposition "${proposal.name}" appliquée.`, 'info');
  };

  const deleteProposal = (id: string) => {
    const existing = proposals.find(p => p.id === id);
    if (!window.confirm(`Supprimer la configuration "${existing?.name || ''}" ?`)) return;

    queueDbLog('Suppression', `Configuration "${existing?.name || id}" supprimée`);
    if (DEFAULT_PROPOSAL_IDS.has(id)) {
      const nextDismissed = dismissedDefaults.includes(id)
        ? dismissedDefaults
        : [...dismissedDefaults, id];
      setDismissedDefaults(nextDismissed);
      safeSetStorage(DISMISSED_DEFAULTS_KEY, JSON.stringify(nextDismissed));
    }
    saveProposals(proposals.filter(p => p.id !== id));
  };

  const handleNewProposal = () => {
    if (!window.confirm('Réinitialiser toutes les places actives sur toutes les salles ?')) return;
    queueDbLog('Réinitialisation', 'Nouveau planning (toutes places actives)');
    commitRooms(prevRooms => prevRooms.map(room => ({
      ...room,
      seats: room.seats.map(seat => ({ ...seat, isActive: true, groupId: undefined, isPmr: false }))
    })));
    setProposalName('');
    setActiveProposalName('');
    showToast('Nouveau planning initialisé.', 'info');
  };

  const handleImportStudentsText = (raw: string) => {
    const parsed = parseStudentsCsv(raw);
    if (parsed.length === 0) {
      showToast('Aucun étudiant reconnu dans le texte/fichier.', 'error');
      return;
    }
    queueDbLog('Étudiants', `Import de ${parsed.length} étudiant(s)`);
    setStudents(parsed);
    setAssignmentSeed(s => s + 1);
    showToast(`${parsed.length} étudiant(s) importé(s) et affecté(s).`, 'success');
  };

  const handleReassignStudents = (strategy?: AssignmentStrategy) => {
    if (strategy) setAssignmentStrategy(strategy);
    setAssignmentSeed(s => s + 1);
    showToast('Répartition des étudiants mise à jour.', 'info');
  };

  const handleClearStudents = () => {
    if (!window.confirm('Effacer la liste des étudiants importés ?')) return;
    setStudents([]);
    showToast('Liste des étudiants vidée.', 'info');
  };

  const handleExportAssignmentsCsv = () => {
    const csv = exportAssignmentsToCsv(rooms, assignments, groups);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `repartition-examen-${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Répartition CSV téléchargée.', 'success');
  };

  const handleExportAttendancePdf = async () => {
    try {
      const { exportAttendanceSheetsToPdf } = await import('./utils/pdfExport');
      exportAttendanceSheetsToPdf(rooms, assignments, {
        proposalTitle: proposalName.trim() || activeProposalName || undefined,
        sessionInfo,
        groups,
      });
      showToast("Feuilles d'émargement PDF téléchargées.", 'success');
    } catch (err) {
      console.error('Failed to export attendance PDF:', err);
      showToast(
        err instanceof Error ? err.message : "Erreur lors de la génération de l'émargement PDF.",
        'error'
      );
    }
  };

  const handleExportRoomPdf = async () => {
    if (!activeRoom) return;
    try {
      const { exportRoomToPdf } = await import('./utils/pdfExport');
      exportRoomToPdf(rooms, activeRoom, {
        proposalTitle: proposalName.trim() || activeProposalName || undefined,
        sessionInfo,
        groups,
      });
      showToast(`Plan PDF de "${activeRoom.name}" téléchargé.`, 'success');
    } catch (err) {
      console.error('Failed to export room PDF:', err);
      showToast("Erreur lors de la génération du PDF.", 'error');
    }
  };

  const handleExportAllPdf = async () => {
    try {
      const { exportAllRoomsToPdf } = await import('./utils/pdfExport');
      exportAllRoomsToPdf(rooms, {
        proposalTitle: proposalName.trim() || activeProposalName || undefined,
        sessionInfo,
        groups,
      });
      showToast('Rapport PDF complet téléchargé.', 'success');
    } catch (err) {
      console.error('Failed to export full PDF:', err);
      showToast("Erreur lors de la génération du PDF complet.", 'error');
    }
  };

  const exportToJson = () => {
    if (proposals.length === 0) {
      showToast('Aucune proposition à exporter.', 'info');
      return;
    }
    const dataStr = JSON.stringify(proposals, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const exportFileDefaultName = `exam-proposals-${new Date().toISOString().split('T')[0]}.json`;

    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
  };

  const importFromJson = (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    const file = event.target.files?.[0];
    if (!file) return;

    fileReader.onload = (e) => {
      try {
        const content = e.target?.result;
        if (typeof content === 'string') {
          const parsed = JSON.parse(content);
          if (!Array.isArray(parsed)) {
            showToast("Format JSON invalide. Il doit s'agir d'une liste de propositions.", 'error');
            return;
          }

          const validItems = parsed.filter(isValidProposal);
          if (validItems.length === 0) {
            showToast('Aucune proposition valide trouvée dans le fichier JSON.', 'error');
            return;
          }

          const existingIds = new Set(proposals.map(p => p.id));
          const newItems = validItems.filter(p => !existingIds.has(p.id));
          if (newItems.length === 0) {
            showToast('Toutes les propositions de ce fichier existent déjà.', 'info');
            return;
          }

          const updated = [...proposals, ...newItems];
          saveProposals(updated);
          const skippedCount = parsed.length - validItems.length;
          const suffix = skippedCount > 0 ? ` (${skippedCount} ignorée(s))` : '';
          showToast(`${newItems.length} proposition(s) importée(s) avec succès.${suffix}`, 'success');
        }
      } catch (err) {
        console.error('Failed to parse JSON', err);
        showToast('Erreur lors de la lecture du fichier JSON.', 'error');
      }
    };
    fileReader.readAsText(file);
    // Reset input
    event.target.value = '';
  };

  const renderGridWithNumbers = (room: RoomLayout, layout: FitLayoutContext) => {
    let globalOffset = 0;

    for (const r of rooms) {
      if (r.id === room.id) break;
      globalOffset += r.seats.filter(s => s.isActive && !s.isHidden).length;
    }

    const blocksMap = new Map<string, Seat[]>();
    room.seats.forEach(s => {
      const bid = getSeatBlockId(s);
      if (!blocksMap.has(bid)) blocksMap.set(bid, []);
      blocksMap.get(bid)!.push(s);
    });

    const blockIds = Array.from(blocksMap.keys());
    if (room.blockOrder) {
      blockIds.sort((a, b) => {
        const indexA = room.blockOrder!.indexOf(a);
        const indexB = room.blockOrder!.indexOf(b);
        if (indexA === -1 && indexB === -1) return a.localeCompare(b);
        if (indexA === -1) return 1;
        if (indexB === -1) return -1;
        return indexA - indexB;
      });
    } else {
      blockIds.sort();
    }

    // Number seats in visual reading order (blockOrder -> row -> col)
    const seatNumbers = new Map<string, number>();
    let counter = globalOffset;
    for (const bid of blockIds) {
      const sortedBlockSeats = [...blocksMap.get(bid)!].sort((a, b) =>
        a.row !== b.row ? a.row - b.row : a.col - b.col
      );
      for (const seat of sortedBlockSeats) {
        if (seat.isActive && !seat.isHidden) {
          counter++;
          seatNumbers.set(seat.id, counter);
        }
      }
    }

    const renderBlockWithNumbers = (seats: Seat[], cols: number, title?: string, blockId?: string) => {
      const rows = Array.from(new Set(seats.map(s => s.row))).sort((a, b) => a - b);
      const rowIndexMap = new Map<number, number>(rows.map((r, idx) => [r, idx]));
      const maxCol = seats.length > 0 ? Math.max(0, ...seats.map(s => s.col)) + 1 : cols;

      return (
        <div className="flex flex-col gap-2 relative group/block">
          {isEditMode && blockId && (
            <div className="absolute -top-6 left-0 right-0 flex justify-center gap-1 opacity-0 group-hover/block:opacity-100 transition-opacity z-50">
              <button onClick={() => moveBlock(room.id, blockId, 'left')} className="px-1.5 py-0.5 bg-indigo-500 text-white text-[8px] font-bold rounded shadow-sm">⬅</button>
              <button onClick={() => moveBlock(room.id, blockId, 'right')} className="px-1.5 py-0.5 bg-indigo-500 text-white text-[8px] font-bold rounded shadow-sm">➡</button>
              <button onClick={() => rotateBlock(room.id, blockId)} className="px-1.5 py-0.5 bg-indigo-500 text-white text-[8px] font-bold rounded shadow-sm">⟳ Pivoter</button>
              <button onClick={() => addCol(room.id, blockId)} className="px-1.5 py-0.5 bg-indigo-500 text-white text-[8px] font-bold rounded shadow-sm">+Col</button>
              <button onClick={() => removeCol(room.id, blockId)} className="px-1.5 py-0.5 bg-red-500 text-white text-[8px] font-bold rounded shadow-sm">-Col</button>
              <button onClick={() => addRow(room.id, blockId)} className="px-1.5 py-0.5 bg-indigo-500 text-white text-[8px] font-bold rounded shadow-sm">+Lig</button>
              <button onClick={() => removeRow(room.id, blockId)} className="px-1.5 py-0.5 bg-red-500 text-white text-[8px] font-bold rounded shadow-sm">-Lig</button>
              <button onClick={() => removeBlock(room.id, blockId)} className="px-1.5 py-0.5 bg-red-600 text-white text-[8px] font-bold rounded shadow-sm">Suppr</button>
            </div>
          )}
          {(blockId && (isEditMode || room.blockNames?.[blockId] || title)) && (
            isEditMode ? (
              <input
                type="text"
                value={room.blockNames?.[blockId] || ''}
                onChange={(e) => updateBlockName(room.id, blockId, e.target.value)}
                placeholder={title || "Nom du bloc..."}
                className="text-[10px] font-black text-center mb-1 bg-transparent border-b border-indigo-500/30 hover:border-indigo-500/60 focus:outline-none focus:border-indigo-500 uppercase tracking-widest w-full text-[var(--text-secondary)] transition-colors"
              />
            ) : (
              <div className="text-[10px] font-black text-[var(--text-secondary)] uppercase tracking-widest text-center mb-1">
                {room.blockNames?.[blockId] || title}
              </div>
            )
          )}
          <div
            className="grid gap-x-[7px] gap-y-[5px] items-center"
            style={{
              gridTemplateColumns: `min-content repeat(${Math.max(cols, maxCol)}, min-content)`,
            }}
          >
            {/* Column Headers (C1, C2... + optional Batch Toggle Buttons) */}
            <div
              className="border-r border-b border-[var(--border-color)] self-stretch"
              style={{ gridColumn: 1, gridRow: 1 }}
            />
            {Array.from({ length: Math.max(cols, maxCol) }).map((_, c) => (
              <div
                key={`col-header-${c}`}
                className="flex flex-col items-center justify-end gap-1 pb-1 border-b border-[var(--border-color)]"
                style={{ gridColumn: c + 2, gridRow: 1 }}
              >
                {isBatchMode && blockId && (
                  <button
                    onClick={() => toggleCol(room.id, blockId, c)}
                    className="w-5 h-4 rounded bg-emerald-500/20 hover:bg-emerald-500 text-[10px] flex items-center justify-center text-white transition-colors"
                    title={`Sélectionner colonne C${c + 1}`}
                  >
                    ✓
                  </button>
                )}
                <span className="text-[9px] font-mono font-bold text-[var(--text-secondary)] whitespace-nowrap leading-none">
                  C{c + 1}
                </span>
              </div>
            ))}

            {/* Row Headers (Labels + Toggles) */}
            {rows.map((r, rowIndex) => (
              <div
                key={`row-header-${r}`}
                className="flex items-center gap-2 pr-2 border-r border-[var(--border-color)] h-5"
                style={{
                  gridColumn: 1,
                  gridRow: rowIndex + 2
                }}
              >
                {isBatchMode && blockId && (
                  <button
                    onClick={() => toggleRow(room.id, blockId, r)}
                    className="w-4 h-4 rounded bg-indigo-500/20 hover:bg-indigo-500 text-[10px] flex items-center justify-center text-white transition-colors shrink-0"
                    title={`Sélectionner ligne R${r + 1}`}
                  >
                    ✓
                  </button>
                )}
                <span className="text-[9px] font-mono font-bold text-[var(--text-secondary)] whitespace-nowrap">
                  {r >= 0 ? `R${r + 1}` : ''}
                </span>
              </div>
            ))}

            {/* Seats */}
            {seats.map(seat => {
              if (seat.isHidden && !isEditMode) return null;
              const seatNumber = (!seat.isHidden && seat.isActive) ? seatNumbers.get(seat.id) : undefined;
              const rowIndex = rowIndexMap.get(seat.row) ?? 0;
              const seatGroup = seat.groupId ? groupColorMap.get(seat.groupId) : undefined;
              const student = (!seat.isHidden && seat.isActive) ? assignments[seat.id] : undefined;
              const studentLabel = student
                ? `${student.lastName.toUpperCase()} ${student.firstName}`.trim()
                : undefined;

              return (
                <div
                  key={seat.id}
                  className={`relative select-none ${seat.isHidden ? 'opacity-30 grayscale scale-90' : ''}`}
                  style={{
                    gridColumn: seat.col + 2,
                    gridRow: rowIndex + 2
                  }}
                  data-seat-number={seatNumber ?? undefined}
                  data-student-name={studentLabel ?? undefined}
                >
                  {seatNumber && (
                    <span className="absolute -top-1 -left-1 text-[8px] font-mono font-black text-white bg-indigo-600 rounded-full w-4 h-4 flex items-center justify-center shadow shadow-indigo-500/40 z-10 pointer-events-none">
                      {seatNumber}
                    </span>
                  )}
                  {seat.isActive && !seat.isHidden && seat.isPmr && (
                    <span className="absolute -top-1 -right-1 text-[7px] font-mono font-black text-white bg-sky-500 rounded-full w-3.5 h-3.5 flex items-center justify-center shadow z-10 pointer-events-none">
                      P
                    </span>
                  )}
                  <SeatBox
                    seat={seat}
                    roomId={room.id}
                    groupColor={seatGroup?.color}
                    groupName={seatGroup?.name}
                    studentLabel={studentLabel}
                    onMouseDown={handleSeatMouseDown}
                    onMouseEnter={handleSeatMouseEnter}
                  />
                </div>
              );
            })}
          </div>
        </div>
      );
    };

    const totalItems = blockIds.length + (isEditMode ? 1 : 0);
    const useMultiRowGrid = !layout.isPortrait && totalItems >= 4;
    const gridColsCount = useMultiRowGrid ? Math.ceil(totalItems / 2) : 1;

    return (
      <div
        className={
          layout.isPortrait && totalItems > 1
            ? 'flex flex-col items-center gap-4 select-none'
            : useMultiRowGrid
              ? 'grid gap-4 items-start justify-items-center select-none'
              : 'flex flex-nowrap items-start justify-center gap-4 select-none'
        }
        style={
          useMultiRowGrid
            ? { gridTemplateColumns: `repeat(${gridColsCount}, max-content)` }
            : undefined
        }
      >
        {blockIds.map((bid, index) => {
          const blockSeats = blocksMap.get(bid)!;
          const maxCol = blockSeats.length > 0 ? Math.max(...blockSeats.map(s => s.col)) + 1 : 0;
          const title = blockIds.length > 1 ? `Bloc ${index + 1}` : undefined;
          return (
            <div key={bid} className="seat-grid-container relative">
              {renderBlockWithNumbers(blockSeats, maxCol, title, bid)}
            </div>
          );
        })}
        {isEditMode && (
          <div
            className="flex items-center justify-center border-2 border-dashed border-[var(--border-color)] rounded-2xl px-6 py-8 hover:bg-[var(--card-bg)] hover:border-indigo-500/50 cursor-pointer transition-colors self-stretch min-h-[120px]"
            onClick={() => addBlock(room.id)}
          >
            <span className="text-[var(--text-secondary)] font-bold uppercase tracking-widest text-xs whitespace-nowrap">+ Nouveau Bloc</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden relative">
      {/* Restore Header Button (Floating) */}
      {!isHeaderVisible && (
        <motion.button
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          onClick={() => setIsHeaderVisible(true)}
          className="fixed top-2 right-6 z-[100] p-2 bg-indigo-600 text-white rounded-xl shadow-xl hover:bg-indigo-500 transition-all border border-indigo-400/30 flex items-center gap-2 group"
          title="Afficher la barre supérieure"
        >
          <ChevronDown className="w-5 h-5" />
          <span className="text-[10px] font-black uppercase tracking-widest overflow-hidden w-0 group-hover:w-20 transition-all">Afficher</span>
        </motion.button>
      )}

      {/* Header & Global Stats */}
      <AnimatePresence>
        {isHeaderVisible && (
          <motion.header 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: 'easeInOut' }}
            className="bg-[var(--bg-header)] border-[var(--nav-border)] border-b px-4 sm:px-8 py-4 sm:py-5 shrink-0 shadow-sm z-30 transition-colors duration-300 overflow-hidden"
          >
        <div className="max-w-full mx-auto flex flex-col lg:flex-row items-center justify-between gap-4 sm:gap-6 px-4 sm:px-8">
          <div className="flex items-center justify-between w-full lg:w-auto gap-5">
            <div className="flex items-center gap-3 sm:gap-5">
              <button 
                onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                className="lg:hidden p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400 shadow-[0_0_15px_rgba(99,102,241,0.2)] drop-shadow-[0_0_5px_rgba(99,102,241,0.5)] transition-all"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="bg-indigo-600 p-2 sm:p-3 rounded-xl sm:rounded-2xl shadow-lg shadow-indigo-500/30">
                <Layout className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black italic tracking-tighter text-[var(--nav-text-primary)]">EXAMENSIM <span className="text-indigo-600 non-italic">PRO</span></h1>
                <p className="text-[8px] sm:text-[10px] text-[var(--nav-text-secondary)] font-black uppercase tracking-widest mt-0.5">Planning & Capacité</p>
              </div>
            </div>

            <div className="lg:hidden flex gap-2">
              <button 
                onClick={() => setShowMobileActions(!showMobileActions)}
                className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400 shadow-[0_0_15px_rgba(99,102,241,0.2)] drop-shadow-[0_0_5px_rgba(99,102,241,0.5)] transition-all"
                title="Options"
              >
                <Settings className={`w-5 h-5 transition-transform duration-500 ${showMobileActions ? 'rotate-90' : ''}`} />
              </button>
              <button 
                onClick={() => setIsDarkMode(!isDarkMode)}
                className="p-2 rounded-xl bg-[var(--nav-btn-bg)] border border-[var(--nav-border)] text-[var(--nav-text-secondary)] hover:text-white transition-all"
              >
                {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <div className="flex gap-2 inline-flex bg-[var(--nav-btn-bg)] p-1 rounded-2xl border border-[var(--nav-border)] shadow-sm">
            <div className="px-3 sm:px-5 py-1.5 sm:py-2 text-center rounded-xl bg-[var(--nav-card-bg)] shadow-sm border border-[var(--nav-border)]/30">
              <p className="text-[8px] sm:text-[9px] uppercase tracking-[0.2em] text-[var(--nav-text-secondary)] font-bold mb-1">Total</p>
              <p className="text-lg sm:text-2xl font-mono font-black text-indigo-600 dark:text-indigo-400 leading-none">{stats.totalPossible}</p>
            </div>
            <button
              onClick={() => setShowExamTools('session')}
              className="px-3 sm:px-5 py-1.5 sm:py-2 text-center rounded-xl bg-[var(--nav-card-bg)] shadow-sm border border-[var(--nav-border)]/30 hover:border-indigo-500/50 transition-colors"
              title="Configurer l'objectif d'étudiants et la session"
            >
              <p className="text-[8px] sm:text-[9px] uppercase tracking-[0.2em] text-[var(--nav-text-secondary)] font-bold mb-1">
                Actives
                {sessionInfo.targetStudents > 0 && (
                  <span className={`ml-1 font-mono ${stats.totalCapacity >= sessionInfo.targetStudents ? 'text-emerald-400' : 'text-rose-400'}`}>
                    ({stats.totalCapacity >= sessionInfo.targetStudents ? '+' : ''}{stats.totalCapacity - sessionInfo.targetStudents})
                  </span>
                )}
              </p>
              <p className="text-lg sm:text-2xl font-mono font-black text-emerald-600 dark:text-emerald-400 leading-none">{stats.totalCapacity}</p>
            </button>
            <button
              onClick={() => setShowExamTools('session')}
              className="hidden sm:block px-3 sm:px-4 py-1.5 sm:py-2 text-center rounded-xl bg-[var(--nav-card-bg)] shadow-sm border border-[var(--nav-border)]/30 hover:border-amber-500/50 transition-colors"
              title={`Surveillants requis (1 pour ${sessionInfo.supervisorRatio}, min ${sessionInfo.minSupervisors}/salle)`}
            >
              <p className="text-[8px] sm:text-[9px] uppercase tracking-[0.2em] text-[var(--nav-text-secondary)] font-bold mb-1">Surv.</p>
              <p className="text-lg sm:text-2xl font-mono font-black text-amber-500 leading-none">{stats.totalSupervisors}</p>
            </button>
          </div>

          <div className="hidden lg:flex gap-2.5 items-center">
            <button 
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="p-2 rounded-xl bg-[var(--nav-btn-bg)] border border-[var(--nav-border)] text-[var(--nav-text-secondary)] hover:text-white transition-all"
              title={isDarkMode ? "Passer au mode clair" : "Passer au mode sombre"}
            >
              {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            <button 
              onClick={() => setIsHeaderVisible(false)}
              className="p-2 rounded-xl bg-[var(--nav-btn-bg)] border border-[var(--nav-border)] text-[var(--nav-text-secondary)] hover:text-white transition-all"
              title="Masquer la barre supérieure"
            >
              <ChevronUp className="w-5 h-5" />
            </button>

            {/* GitHub Cloud Sync: 1-click Publish & Load */}
            <div className="flex items-center rounded-xl border border-sky-500/30 bg-sky-500/10 overflow-hidden">
              <button
                onClick={() => handlePublishToGitHub()}
                disabled={isSyncPublishing || isSyncLoading}
                className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-black uppercase tracking-wider text-sky-300 hover:bg-sky-600 hover:text-white disabled:opacity-40 transition-all"
                title="Publier mon travail sur GitHub pour qu'un autre navigateur puisse le charger"
              >
                <CloudUpload className={`w-3.5 h-3.5 ${isSyncPublishing ? 'animate-bounce' : ''}`} />
                {isSyncPublishing ? '...' : 'Publier'}
              </button>
              <div className="w-px h-5 bg-sky-500/30" />
              <button
                onClick={handleLoadFromGitHub}
                disabled={isSyncPublishing || isSyncLoading}
                className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-black uppercase tracking-wider text-sky-300 hover:bg-sky-600 hover:text-white disabled:opacity-40 transition-all"
                title="Charger le dernier travail partagé sur GitHub (aucun token requis)"
              >
                <CloudDownload className={`w-3.5 h-3.5 ${isSyncLoading ? 'animate-bounce' : ''}`} />
                {isSyncLoading ? '...' : 'Charger'}
              </button>
              <div className="w-px h-5 bg-sky-500/30" />
              <button
                onClick={() => setShowSyncModal(true)}
                className="px-2 py-2 text-sky-400 hover:bg-sky-600 hover:text-white transition-all"
                title="Paramètres de synchronisation GitHub (token, dépôt, note)"
              >
                <Cloud className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick={() => setShowSqliteModal(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-600 hover:text-white text-xs font-black uppercase tracking-widest transition-all"
              title={
                dbError
                  ? `Erreur SQLite : ${dbError}`
                  : dbStats?.ready
                    ? `Base SQLite active (${(dbStats.sizeBytes / 1024).toFixed(1)} Ko) — Cliquer pour ouvrir`
                    : 'Initialisation SQLite...'
              }
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  dbError
                    ? 'bg-red-500'
                    : dbStats?.ready
                      ? dbSaving
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-emerald-400'
                      : 'bg-slate-400 animate-pulse'
                }`}
              />
              <Database className="w-3.5 h-3.5" /> SQLite
            </button>

            <button
              onClick={() => setShowExamTools('session')}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500 hover:text-white text-xs font-black uppercase tracking-widest transition-all"
              title="Session, Groupes Anti-triche, Étudiants & Émargement"
            >
              <SlidersHorizontal className="w-4 h-4" /> Examen
              {students.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[9px] bg-white/20 text-white font-mono">
                  {students.length}
                </span>
              )}
            </button>

            <button 
              onClick={() => setIsEditMode(!isEditMode)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-black uppercase tracking-widest transition-all ${isEditMode ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-500/20' : 'bg-[var(--nav-btn-bg)] border-[var(--nav-border)] text-[var(--nav-text-secondary)] hover:text-white'}`}
            >
              <Edit3 className="w-4 h-4" /> {isEditMode ? 'Terminer' : 'Éditer'}
            </button>
            
            <button 
              onClick={() => setShowSaved(true)}
              className="flex items-center gap-2 px-3 py-2 text-xs font-black uppercase tracking-widest text-[var(--nav-text-secondary)] hover:text-white transition-colors"
            >
              <FolderOpen className="w-4 h-4" /> Historique
            </button>

            <div className="flex gap-1 border-x border-[var(--nav-border)] px-4 mx-2 items-center">
              <button
                onClick={handleExportAllPdf}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-black uppercase tracking-widest text-rose-400 hover:text-white hover:bg-rose-500/20 border border-rose-500/25 rounded-lg transition-all mr-1"
                title="Exporter le rapport complet (toutes les salles actives) en PDF"
              >
                <FileDown className="w-4 h-4" /> PDF
              </button>
              <button 
                onClick={exportToJson}
                className="p-2 text-[var(--nav-text-secondary)] hover:text-indigo-400 hover:bg-white/10 rounded-lg transition-all"
                title="Exporter en JSON"
              >
                <Download className="w-5 h-5" />
              </button>
              <label className="p-2 text-[var(--nav-text-secondary)] hover:text-emerald-400 hover:bg-white/10 rounded-lg transition-all cursor-pointer" title="Importer un JSON">
                <Upload className="w-5 h-5" />
                <input type="file" accept=".json" onChange={importFromJson} className="hidden" />
              </label>
            </div>

            <button 
              onClick={handleNewProposal}
              className="flex items-center gap-2 px-4 py-2 text-xs font-black uppercase tracking-widest text-indigo-400 hover:text-white border border-indigo-500/20 bg-indigo-500/10 rounded-xl transition-all"
            >
              <Plus className="w-4 h-4" /> Nouveau
            </button>
            <div className="flex bg-[var(--nav-btn-bg)] p-1 rounded-xl border border-[var(--nav-border)]">
              <input 
                type="text" 
                placeholder="Nom prop..."
                className="bg-transparent px-3 py-1.5 text-xs focus:outline-none w-32 font-medium text-[var(--nav-text-primary)] placeholder-[var(--nav-text-secondary)]"
                value={proposalName}
                onChange={(e) => setProposalName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && proposalName.trim()) {
                    handleSaveProposal();
                  }
                }}
              />
              <button 
                onClick={handleSaveProposal}
                disabled={!proposalName.trim()}
                className="bg-indigo-600 text-white px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-widest hover:bg-indigo-500 transition-all disabled:opacity-30 disabled:grayscale"
              >
                Sauver
              </button>
            </div>
            

          </div>
        </div>
      </motion.header>
      )}
      </AnimatePresence>

      {/* Mobile Actions Dropdown */}
      <AnimatePresence>
        {showMobileActions && (
          <div className="fixed inset-0 z-[60] lg:hidden">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowMobileActions(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, y: -20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.95 }}
              className="absolute top-20 right-4 w-72 bg-[var(--bg-header)] border border-[var(--nav-border)] rounded-2xl shadow-2xl p-4 flex flex-col gap-3 z-50"
            >
              <p className="text-[10px] font-black text-[var(--nav-text-secondary)] uppercase tracking-[0.2em] px-2 mb-1">Actions & Paramètres</p>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => { setShowMobileActions(false); handlePublishToGitHub(); }}
                  disabled={isSyncPublishing || isSyncLoading}
                  className="flex items-center justify-center gap-1.5 py-3 bg-sky-500/10 border border-sky-500/30 rounded-xl text-[10px] font-black uppercase text-sky-400 hover:bg-sky-600 hover:text-white transition-all disabled:opacity-40"
                >
                  <CloudUpload className="w-4 h-4" /> Publier
                </button>
                <button
                  onClick={() => { setShowMobileActions(false); handleLoadFromGitHub(); }}
                  disabled={isSyncPublishing || isSyncLoading}
                  className="flex items-center justify-center gap-1.5 py-3 bg-sky-500/10 border border-sky-500/30 rounded-xl text-[10px] font-black uppercase text-sky-400 hover:bg-sky-600 hover:text-white transition-all disabled:opacity-40"
                >
                  <CloudDownload className="w-4 h-4" /> Charger
                </button>
              </div>

              <button
                onClick={() => { setShowSyncModal(true); setShowMobileActions(false); }}
                className="flex items-center gap-3 px-4 py-2.5 bg-[var(--nav-btn-bg)] border border-[var(--nav-border)] rounded-xl text-[10px] font-black uppercase tracking-widest text-sky-400 hover:text-white transition-all"
              >
                <Cloud className="w-4 h-4" /> Paramètres Sync GitHub
              </button>

              <button
                onClick={() => { setShowExamTools('session'); setShowMobileActions(false); }}
                className="flex items-center gap-3 px-4 py-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs font-black uppercase tracking-widest text-amber-400 hover:bg-amber-500 hover:text-white transition-all"
              >
                <SlidersHorizontal className="w-4 h-4" /> Examen & Logistique
              </button>

              <button
                onClick={() => { setShowSqliteModal(true); setShowMobileActions(false); }}
                className="flex items-center gap-3 px-4 py-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs font-black uppercase tracking-widest text-emerald-400 hover:bg-emerald-600 hover:text-white transition-all"
              >
                <Database className="w-4 h-4" /> Base SQLite (.db)
              </button>
              
              <button 
                onClick={() => { setIsEditMode(!isEditMode); setShowMobileActions(false); }}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-xs font-black uppercase tracking-widest transition-all ${isEditMode ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-500/20' : 'bg-[var(--nav-btn-bg)] border-[var(--nav-border)] text-[var(--nav-text-secondary)] hover:text-white'}`}
              >
                <Edit3 className="w-4 h-4" /> {isEditMode ? 'Terminer' : 'Éditer'}
              </button>

              <button 
                onClick={() => { setShowSaved(true); setShowMobileActions(false); }}
                className="flex items-center gap-3 px-4 py-3 bg-[var(--nav-btn-bg)] border border-[var(--nav-border)] rounded-xl text-xs font-black uppercase tracking-widest text-[var(--nav-text-secondary)] hover:text-white transition-colors"
              >
                <FolderOpen className="w-4 h-4" /> Historique
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => { handleExportRoomPdf(); setShowMobileActions(false); }}
                  className="flex items-center justify-center gap-2 py-3 bg-[var(--nav-btn-bg)] border border-rose-500/30 rounded-xl text-[10px] font-black uppercase text-rose-400 hover:text-white hover:bg-rose-500/20 transition-all"
                >
                  <FileText className="w-4 h-4" /> PDF Salle
                </button>
                <button
                  onClick={() => { handleExportAllPdf(); setShowMobileActions(false); }}
                  className="flex items-center justify-center gap-2 py-3 bg-[var(--nav-btn-bg)] border border-rose-500/30 rounded-xl text-[10px] font-black uppercase text-rose-400 hover:text-white hover:bg-rose-500/20 transition-all"
                >
                  <FileDown className="w-4 h-4" /> PDF Tout
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button 
                  onClick={() => { exportToJson(); setShowMobileActions(false); }}
                  className="flex items-center justify-center gap-2 py-3 bg-[var(--nav-btn-bg)] border border-[var(--nav-border)] rounded-xl text-[10px] font-black uppercase text-[var(--nav-text-secondary)] hover:text-indigo-400 transition-all"
                >
                  <Download className="w-4 h-4" /> JSON
                </button>
                <label className="flex items-center justify-center gap-2 py-3 bg-[var(--nav-btn-bg)] border border-[var(--nav-border)] rounded-xl text-[10px] font-black uppercase text-[var(--nav-text-secondary)] hover:text-emerald-400 transition-all cursor-pointer">
                  <Upload className="w-4 h-4" /> Importer
                  <input type="file" accept=".json" onChange={importFromJson} className="hidden" />
                </label>
              </div>

              <div className="h-px bg-[var(--nav-border)] my-1" />

              <div className="flex flex-col gap-2">
                <div className="flex bg-[var(--nav-btn-bg)] p-1 rounded-xl border border-[var(--nav-border)]">
                  <input 
                    type="text" 
                    placeholder="Nom prop..."
                    className="bg-transparent px-3 py-2 text-xs focus:outline-none flex-1 font-medium text-[var(--nav-text-primary)] placeholder-[var(--nav-text-secondary)]"
                    value={proposalName}
                    onChange={(e) => setProposalName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && proposalName.trim()) {
                        handleSaveProposal();
                        setShowMobileActions(false);
                      }
                    }}
                  />
                  <button 
                    onClick={() => { handleSaveProposal(); setShowMobileActions(false); }}
                    disabled={!proposalName.trim()}
                    className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-indigo-500 transition-all disabled:opacity-30"
                  >
                    OK
                  </button>
                </div>
                <button 
                  onClick={() => { handleNewProposal(); setShowMobileActions(false); }}
                  className="w-full py-3 text-xs font-black uppercase tracking-widest text-indigo-400 border border-indigo-500/20 bg-indigo-500/5 rounded-xl transition-all"
                >
                  + Nouveau Planning
                </button>
              </div>

              <div className="flex items-center justify-between px-3 py-3 border border-[var(--nav-border)] rounded-xl bg-[var(--nav-btn-bg)] mt-1">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="magnifier-toggle-mobile"
                    checked={magnifierEnabled}
                    onChange={(e) => setMagnifierEnabled(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded"
                  />
                  <label htmlFor="magnifier-toggle-mobile" className="text-xs font-bold text-[var(--nav-text-secondary)]">
                    Activer Loupe
                  </label>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex flex-1 overflow-hidden relative">
        {/* Navigation Rail */}
        <nav className={`
          ${isSidebarOpen ? 'translate-x-0 w-72' : '-translate-x-full lg:translate-x-0 lg:w-20'} 
          fixed lg:relative h-full bg-[var(--bg-sidebar)] border-[var(--nav-border)] border-r p-4 flex flex-col gap-1 overflow-y-auto shrink-0 shadow-2xl z-40 transition-all duration-300 scrollbar-none
        `}>
          <div className="flex items-center justify-between mb-4 mt-2 px-2">
            <p className={`text-[10px] font-black text-[var(--nav-text-secondary)] uppercase tracking-[0.3em] ${!isSidebarOpen && 'lg:hidden'}`}>Salles</p>
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="hidden lg:flex p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-400 shadow-[0_0_15px_rgba(99,102,241,0.2)] drop-shadow-[0_0_5px_rgba(99,102,241,0.5)] hover:bg-indigo-500/20 hover:text-indigo-300 transition-all"
            >
              {isSidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
            <button 
              onClick={() => setIsSidebarOpen(false)}
              className="lg:hidden p-1.5 rounded-lg bg-[var(--nav-btn-bg)] border border-[var(--nav-border)] text-[var(--nav-text-secondary)] hover:text-white transition-all"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>

          {rooms.map(room => (
            <button
              key={room.id}
              onClick={() => {
                setActiveRoomId(room.id);
                if (window.innerWidth < 1024) setIsSidebarOpen(false);
              }}
              className={`room-nav-btn ${
                activeRoomId === room.id ? 'room-nav-btn-active' : 'room-nav-btn-inactive'
              } ${!isSidebarOpen && 'lg:px-0 lg:justify-center'}`}
              title={!isSidebarOpen ? room.name : ''}
            >
              <span className={`text-sm font-bold truncate ${!isSidebarOpen && 'lg:hidden'}`}>{room.name}</span>
              {isSidebarOpen ? (
                <span className="text-[10px] font-mono font-black px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 ml-2 shrink-0">{room.seats.filter(s => s.isActive && !s.isHidden).length}</span>
              ) : (
                <span className="hidden lg:flex text-[10px] font-mono font-black">{room.name.substring(0, 2).toUpperCase()}</span>
              )}
            </button>
          ))}
          
          {isEditMode && (
            <button 
              onClick={addRoom}
              className={`mt-2 w-full text-center py-3 border border-dashed border-[var(--nav-border)] rounded-xl text-[10px] font-black uppercase text-[var(--nav-text-secondary)] hover:bg-[var(--nav-btn-bg)] hover:text-white transition-all ${!isSidebarOpen && 'lg:px-0'}`}
            >
              {isSidebarOpen ? '+ Nouvelle Salle' : '+'}
            </button>
          )}

          <div className="mt-8 pt-8 border-t border-[var(--nav-border)]">
            <p className={`text-[10px] font-black text-[var(--nav-text-secondary)] uppercase tracking-[0.3em] mb-4 px-2 ${!isSidebarOpen && 'lg:hidden'}`}>Historique</p>
            <div className="space-y-2 px-2">
              {proposals.slice(0, 5).map(p => (
                <div key={p.id} className="group relative">
                  <button
                    onClick={() => {
                      loadProposal(p);
                      if (window.innerWidth < 1024) setIsSidebarOpen(false);
                    }}
                    className={`w-full text-left p-3 bg-[var(--nav-card-bg)] rounded-xl border border-[var(--nav-border)] hover:border-indigo-500/50 transition-all ${!isSidebarOpen && 'lg:p-2 lg:flex lg:justify-center'}`}
                    title={!isSidebarOpen ? p.name : ''}
                  >
                    {isSidebarOpen ? (
                      <>
                        <div className="flex justify-between items-start mb-1">
                          <span className="text-xs font-bold text-[var(--nav-text-primary)] truncate pr-6">{p.name}</span>
                          <span className="text-[9px] font-mono font-bold text-indigo-400 shrink-0">
                            {countProposalSeats(p, rooms)}p
                          </span>
                        </div>
                        <span className="text-[9px] text-[var(--nav-text-secondary)] block">{p.timestamp}</span>
                      </>
                    ) : (
                      <FolderOpen className="w-4 h-4 text-indigo-400" />
                    )}
                  </button>
                  {isSidebarOpen && (
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteProposal(p.id);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-600 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all hover:bg-red-400/10 rounded-lg"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </nav>

        {/* Backdrop for mobile sidebar */}
        {isSidebarOpen && (
          <div 
            className="fixed inset-0 bg-black/50 z-30 lg:hidden backdrop-blur-sm"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}

        {/* Viewport */}
        <section className="flex-1 p-2 sm:p-4 relative flex flex-col overflow-hidden bg-[var(--bg-main)]">
          <div className="w-full h-full flex flex-col mx-auto max-w-full">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between mb-2.5 border-[var(--border-color)] border-b pb-2.5 shrink-0 transition-colors duration-300 gap-2.5">
              <div>
                <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tighter italic text-[var(--text-primary)] flex items-baseline flex-wrap gap-2 sm:gap-3 transition-colors duration-300">
                  {activeRoom.name}
                  <span className="text-xs sm:text-base font-mono font-black not-italic tracking-normal lowercase underline decoration-indigo-500/30 underline-offset-4">
                    <span className="text-emerald-600 dark:text-emerald-400 drop-shadow-[0_0_3px_rgba(16,185,129,0.5)] dark:drop-shadow-[0_0_5px_rgba(52,211,153,0.6)]">
                      {activeRoom.seats.filter(s => s.isActive && !s.isHidden).length}
                    </span>
                    <span className="text-indigo-600 dark:text-indigo-400 drop-shadow-[0_0_3px_rgba(99,102,241,0.5)] dark:drop-shadow-[0_0_5px_rgba(129,140,248,0.6)]">
                      {" "}/ {activeRoom.seats.filter(s => !s.isHidden).length} unités
                    </span>
                  </span>
                  {isEditMode && (
                    <button
                      onClick={() => renameRoom(activeRoom.id)}
                      className="p-2 text-indigo-500 hover:bg-indigo-500/10 rounded-xl transition-colors"
                      title="Renommer cette salle"
                    >
                      <Pencil className="w-4 h-4 sm:w-5 sm:h-5" />
                    </button>
                  )}
                  {isEditMode && rooms.length > 1 && (
                    <button
                      onClick={() => removeRoom(activeRoom.id)}
                      className="p-2 text-red-500 hover:bg-red-500/10 rounded-xl transition-colors"
                      title="Supprimer cette salle"
                    >
                      <Trash2 className="w-4 h-4 sm:w-5 sm:h-5" />
                    </button>
                  )}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 mb-1">
                {/* Undo / Redo */}
                <div className="flex items-center rounded-xl border border-[var(--border-color)] bg-[var(--btn-secondary-bg)] overflow-hidden">
                  <button
                    onClick={handleUndo}
                    disabled={history.past.length === 0}
                    className="p-2 sm:p-2.5 text-[var(--btn-secondary-text)] hover:text-indigo-500 disabled:opacity-30 transition-colors"
                    title="Annuler (Ctrl+Z)"
                  >
                    <Undo2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                  <div className="w-px h-5 bg-[var(--border-color)] opacity-50" />
                  <button
                    onClick={handleRedo}
                    disabled={history.future.length === 0}
                    className="p-2 sm:p-2.5 text-[var(--btn-secondary-text)] hover:text-indigo-500 disabled:opacity-30 transition-colors"
                    title="Rétablir (Ctrl+Y)"
                  >
                    <Redo2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                </div>

                {/* Active Paint Tool Indicator (Group or PMR) */}
                {paintTool.kind !== 'toggle' && (
                  <button
                    onClick={() => setPaintTool({ kind: 'toggle' })}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-white shadow transition-all"
                    style={{
                      backgroundColor:
                        paintTool.kind === 'pmr'
                          ? '#0284c7'
                          : groupColorMap.get(paintTool.groupId)?.color || '#4f46e5',
                      borderColor: 'rgba(255,255,255,0.25)',
                    }}
                    title="Cliquer pour revenir au mode normal"
                  >
                    {paintTool.kind === 'pmr' ? (
                      <>
                        <Accessibility className="w-3.5 h-3.5" /> Pinceau PMR ×
                      </>
                    ) : (
                      <>Pinceau: {groupColorMap.get(paintTool.groupId)?.name || 'Groupe'} ×</>
                    )}
                  </button>
                )}

                <button 
                  onClick={() => setMagnifierEnabled(!magnifierEnabled)}
                  className={`flex items-center gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border text-[9px] sm:text-[10px] font-black uppercase tracking-widest transition-all ${magnifierEnabled ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-500/20' : 'bg-[var(--btn-secondary-bg)] border-[var(--border-color)] text-[var(--btn-secondary-text)] hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-slate-700 dark:hover:text-white'}`}
                >
                  <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> {magnifierEnabled ? 'Loupe: On' : 'Loupe: Off'}
                </button>

                <button 
                  onClick={() => setIsBatchMode(!isBatchMode)}
                  className={`flex items-center gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border text-[9px] sm:text-[10px] font-black uppercase tracking-widest transition-all ${isBatchMode ? 'bg-emerald-600 border-emerald-500 text-white shadow-lg shadow-emerald-500/20' : 'bg-[var(--btn-secondary-bg)] border-[var(--border-color)] text-[var(--btn-secondary-text)] hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-slate-700 dark:hover:text-white'}`}
                >
                  <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> {isBatchMode ? 'Batch: On' : 'Batch: Off'}
                </button>

                {isBatchMode && (
                  <button 
                    onClick={() => setIsAlternating(!isAlternating)}
                    className={`flex items-center gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border text-[9px] sm:text-[10px] font-black uppercase tracking-widest transition-all ${isAlternating ? 'bg-amber-500 border-amber-400 text-white shadow-lg shadow-amber-500/20' : 'bg-[var(--btn-secondary-bg)] border-[var(--border-color)] text-[var(--btn-secondary-text)] hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-slate-700 dark:hover:text-white'}`}
                  >
                    <Shuffle className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> {isAlternating ? 'Saut: On' : 'Saut: Off'}
                  </button>
                )}

                {/* Presets / Anti-triche Dropdown */}
                <div className="relative">
                  <button
                    onClick={() => setShowPresetsMenu(v => !v)}
                    className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border text-[9px] sm:text-[10px] font-black uppercase tracking-widest transition-all ${
                      showPresetsMenu
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-[var(--btn-secondary-bg)] border-[var(--border-color)] text-[var(--btn-secondary-text)] hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-slate-700 dark:hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Dispositions
                  </button>

                  {showPresetsMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-30"
                        onClick={() => setShowPresetsMenu(false)}
                      />
                      <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] shadow-2xl p-2 z-40 flex flex-col gap-1">
                        <button
                          onClick={() => handleApplyPreset(activeRoom.id, 'checkerboard')}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-[var(--text-primary)] hover:bg-indigo-500/15 hover:text-indigo-500 transition-colors"
                        >
                          Quinconce / Damier (Anti-triche)
                        </button>
                        <button
                          onClick={() => handleApplyPreset(activeRoom.id, 'checkerboard-alt')}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-[var(--text-primary)] hover:bg-indigo-500/15 hover:text-indigo-500 transition-colors"
                        >
                          Quinconce inversé
                        </button>
                        <button
                          onClick={() => handleApplyPreset(activeRoom.id, 'alt-cols')}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-[var(--text-primary)] hover:bg-indigo-500/15 hover:text-indigo-500 transition-colors"
                        >
                          1 colonne sur 2
                        </button>
                        <button
                          onClick={() => handleApplyPreset(activeRoom.id, 'alt-rows')}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-[var(--text-primary)] hover:bg-indigo-500/15 hover:text-indigo-500 transition-colors"
                        >
                          1 rangée sur 2
                        </button>
                        <div className="h-px bg-[var(--border-color)] my-1" />
                        <button
                          onClick={() => handleFillExactCount(activeRoom.id)}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors"
                        >
                          Remplir exactement N places…
                        </button>
                        <button
                          onClick={() => {
                            setShowPresetsMenu(false);
                            setShowExamTools('groups');
                          }}
                          className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 transition-colors"
                        >
                          Brasser Promotions / PMR…
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div className="hidden sm:block w-px h-8 bg-[var(--border-color)] mx-1 opacity-30" />
                <button 
                  onClick={() => setAllSeats(activeRoom.id, true)}
                  className="px-3 sm:px-4 py-2 sm:py-2.5 bg-[var(--btn-secondary-bg)] border border-[var(--border-color)] rounded-xl text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--btn-secondary-text)] hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-slate-700 dark:hover:text-white hover:border-indigo-200 transition-all shadow-sm active:scale-95"
                >
                  Tout Activer
                </button>
                <button 
                  onClick={() => setAllSeats(activeRoom.id, false)}
                  className="px-3 sm:px-4 py-2 sm:py-2.5 bg-[var(--btn-secondary-bg)] border border-[var(--border-color)] rounded-xl text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--btn-secondary-text)] hover:bg-red-50 hover:text-red-500 dark:hover:bg-slate-700 dark:hover:text-white hover:border-red-200 transition-all shadow-sm active:scale-95"
                >
                  Tout Vider
                </button>
                <button
                  onClick={handleExportRoomPdf}
                  className="flex items-center gap-2 px-3 sm:px-4 py-2 sm:py-2.5 bg-rose-600/10 border border-rose-500/30 rounded-xl text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white hover:border-rose-500 transition-all shadow-sm active:scale-95"
                  title={`Exporter le plan de "${activeRoom.name}" en PDF`}
                >
                  <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> PDF Salle
                </button>
              </div>
            </div>

            <div className="flex-1 border-[var(--border-color)] bg-[var(--card-bg)] rounded-2xl sm:rounded-3xl p-1.5 sm:p-2.5 flex flex-col items-center justify-center overflow-hidden shadow-xl shadow-slate-200/50 dark:shadow-none transition-colors duration-300 relative group">
              {/* Subtle grid background for the room container in light mode */}
              <div className="absolute inset-0 opacity-[0.03] dark:hidden pointer-events-none" style={{ backgroundImage: 'radial-gradient(#000 1px, transparent 0)', backgroundSize: '24px 24px' }} />
              
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeRoom.id}
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 1.02 }}
                  transition={{ duration: 0.15 }}
                  className="w-full h-full"
                >
                  <FitContainer>
                    {(layout) => renderGridWithNumbers(activeRoom, layout)}
                  </FitContainer>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </section>

        {/* Magnifier Overlay */}
        <Magnifier enabled={magnifierEnabled} resetKey={activeRoom.id} />
      </main>

      {/* Proposals Modal */}
      <AnimatePresence>
        {showSaved && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSaved(false)}
              className="absolute inset-0 bg-zinc-950/60 backdrop-blur-sm transition-colors duration-300"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-[var(--card-bg)] rounded-3xl shadow-2xl border border-[var(--border-color)] overflow-hidden transition-colors duration-300"
            >
              <div className="p-6 border-b border-[var(--border-color)] flex items-center justify-between">
                <h3 className="text-xl font-black uppercase italic tracking-tight text-[var(--text-primary)]">Configurations Archivées</h3>
                <button onClick={() => setShowSaved(false)} className="text-slate-500 hover:text-indigo-500 transition-colors">
                  <XCircle className="w-6 h-6" />
                </button>
              </div>
              <div className="max-h-[60vh] overflow-y-auto p-6 space-y-3 bg-[var(--bg-main)] transition-colors duration-300">
                {proposals.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 bg-[var(--bg-main)] rounded-2xl border border-[var(--border-color)] border-dashed">
                    <p className="text-xs uppercase font-black tracking-widest">Aucune donnée archivée</p>
                  </div>
                ) : (
                  proposals.map(p => (
                    <div key={p.id} className="group p-4 bg-[var(--card-bg)] rounded-2xl border border-[var(--border-color)] flex items-center justify-between gap-3 hover:border-indigo-500/30 transition-all shadow-sm">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-[var(--text-primary)] truncate">{p.name}</h4>
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-400 shrink-0">
                            {countProposalSeats(p, rooms)} pl.
                          </span>
                        </div>
                        <p className="text-[10px] font-mono text-[var(--text-secondary)]">{p.timestamp}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => renameProposal(p.id)}
                          className="p-2 text-slate-500 hover:text-indigo-400 hover:bg-indigo-400/10 rounded-lg transition-all"
                          title="Renommer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => updateExistingProposal(p.id)}
                          className="p-2 text-slate-500 hover:text-emerald-400 hover:bg-emerald-400/10 rounded-lg transition-all"
                          title="Mettre à jour avec le planning actuel"
                        >
                          <Save className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => loadProposal(p)}
                          className="flex items-center gap-2 px-3.5 py-2 bg-indigo-600/20 text-indigo-400 dark:text-indigo-300 rounded-lg text-xs font-black uppercase tracking-widest hover:bg-indigo-600 hover:text-white transition-colors border border-indigo-500/20"
                        >
                          Appliquer
                        </button>
                        <button 
                          onClick={() => deleteProposal(p.id)}
                          className="p-2 text-slate-500 hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-all"
                          title="Supprimer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Exam Simulation, Groups & Students Modal */}
      <AnimatePresence>
        {showExamTools && (
          <ExamToolsModal
            initialTab={showExamTools}
            onClose={() => setShowExamTools(false)}
            rooms={rooms}
            activeRoom={activeRoom}
            totalActiveSeats={stats.totalCapacity}
            sessionInfo={sessionInfo}
            onUpdateSessionInfo={setSessionInfo}
            onResetDefaultRooms={resetDefaultRooms}
            groups={groups}
            onUpdateGroups={setGroups}
            paintTool={paintTool}
            onSelectPaintTool={tool => {
              setPaintTool(tool);
              if (tool.kind !== 'toggle') {
                setShowExamTools(false);
                showToast(
                  tool.kind === 'pmr'
                    ? 'Pinceau PMR activé : cliquez ou glissez sur les places.'
                    : `Pinceau "${groups.find(g => g.id === tool.groupId)?.name || 'Groupe'}" activé.`,
                  'info'
                );
              }
            }}
            onApplyGroupMix={handleApplyGroupMix}
            onClearSeatGroups={handleClearSeatGroups}
            students={students}
            assignments={assignments}
            assignmentStrategy={assignmentStrategy}
            onChangeStrategy={setAssignmentStrategy}
            onImportStudentsText={handleImportStudentsText}
            onReassignStudents={handleReassignStudents}
            onClearStudents={handleClearStudents}
            onExportAttendancePdf={handleExportAttendancePdf}
            onExportAssignmentsCsv={handleExportAssignmentsCsv}
          />
        )}
      </AnimatePresence>

      {/* Standalone SQLite Database Modal */}
      <AnimatePresence>
        {showSqliteModal && (
          <SqliteModal
            onClose={() => setShowSqliteModal(false)}
            dbStats={dbStats}
            dbSaving={dbSaving}
            dbError={dbError}
            changeLogs={changeLogs}
            onRetryInit={handleRetryDbInit}
            onForceSaveDb={handleForceSaveDb}
            onExportSqliteDb={handleExportSqliteDb}
            onImportSqliteDb={handleImportSqliteDb}
            onClearChangeLogs={handleClearChangeLogs}
          />
        )}
      </AnimatePresence>

      {/* Standalone GitHub Cloud Sync Modal */}
      <AnimatePresence>
        {showSyncModal && (
          <GitHubSyncModal
            onClose={() => setShowSyncModal(false)}
            config={syncConfig}
            onUpdateConfig={handleUpdateSyncConfig}
            isPublishing={isSyncPublishing}
            isLoading={isSyncLoading}
            lastSyncMeta={lastSyncMeta}
            syncError={syncError}
            onPublish={handlePublishToGitHub}
            onLoad={handleLoadFromGitHub}
          />
        )}
      </AnimatePresence>

      {/* Toast Notifications */}
      <AnimatePresence>
        {toast && <Toast message={toast.message} type={toast.type} />}
      </AnimatePresence>
    </div>
  );
}

interface SeatBoxProps {
  seat: Seat;
  roomId: string;
  groupColor?: string;
  groupName?: string;
  studentLabel?: string;
  onMouseDown: (roomId: string, seat: Seat) => void;
  onMouseEnter: (roomId: string, seatId: string) => void;
}

const SeatBox = React.memo(({
  seat,
  roomId,
  groupColor,
  groupName,
  studentLabel,
  onMouseDown,
  onMouseEnter,
}: SeatBoxProps) => {
  const customActive = seat.isActive && Boolean(groupColor);
  const tooltipParts = [`R${seat.row + 1}-C${seat.col + 1}`];
  if (groupName) tooltipParts.push(groupName);
  if (seat.isPmr) tooltipParts.push('PMR');
  if (studentLabel) tooltipParts.push(studentLabel);

  return (
    <button
      type="button"
      onMouseDown={e => {
        if (e.button !== 0) return;
        e.preventDefault();
        onMouseDown(roomId, seat);
      }}
      onClick={e => {
        if (e.detail === 0) {
          onMouseDown(roomId, seat);
        }
      }}
      onMouseEnter={() => onMouseEnter(roomId, seat.id)}
      className={`
        realistic-seat-container active:scale-90 select-none
        ${seat.isActive ? 'seat-active' : 'seat-inactive'}
      `}
      title={tooltipParts.join(' · ')}
    >
      <div
        className="realistic-desk"
        style={
          customActive
            ? {
                backgroundColor: groupColor,
                borderColor: groupColor,
                boxShadow: `0 2px 6px ${groupColor}55`,
              }
            : undefined
        }
      />
      <div
        className="realistic-chair"
        style={
          customActive
            ? {
                borderColor: groupColor,
                backgroundColor: `${groupColor}33`,
              }
            : undefined
        }
      />
    </button>
  );
});

SeatBox.displayName = 'SeatBox';

interface MagnifierProps {
  enabled: boolean;
  resetKey: string;
}

const MAGNIFIER_CURSOR_URL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='10' fill='none' stroke='%234f46e5' stroke-width='2'/%3E%3C/svg%3E";

/**
 * Magnifier — self-contained RAF-throttled lens that zooms the hovered
 * seat-grid-container without triggering React re-renders on mousemove.
 */
const Magnifier = ({ enabled, resetKey }: MagnifierProps) => {
  const ZOOM = 2.2;
  const LENS_R = 88; // lens radius in px

  const [isOverSeats, setIsOverSeats] = useState(false);
  const [seatLabel, setSeatLabel] = useState<string | null>(null);
  const [studentName, setStudentName] = useState<string | null>(null);
  const lensRef = useRef<HTMLDivElement | null>(null);
  const activeContainerRef = useRef<HTMLElement | null>(null);
  const lastCoordsRef = useRef({ x: -9999, y: -9999 });

  const resetContainer = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    el.style.transform = '';
    el.style.transformOrigin = '';
    el.style.transition = '';
    el.style.zIndex = '';
  }, []);

  // Reset zoomed container when switching rooms
  useEffect(() => {
    resetContainer(activeContainerRef.current);
    activeContainerRef.current = null;
    setIsOverSeats(false);
    setSeatLabel(null);
    setStudentName(null);
  }, [resetKey, resetContainer]);

  useEffect(() => {
    if (!enabled) {
      resetContainer(activeContainerRef.current);
      activeContainerRef.current = null;
      document.body.style.cursor = '';
      setIsOverSeats(false);
      setSeatLabel(null);
      setStudentName(null);
      return;
    }

    let rafId: number | null = null;
    let pendingEvent: { x: number; y: number } | null = null;

    const processPointer = () => {
      rafId = null;
      if (!pendingEvent) return;
      const { x, y } = pendingEvent;
      pendingEvent = null;
      lastCoordsRef.current = { x, y };

      if (lensRef.current) {
        lensRef.current.style.transform = `translate3d(${x - LENS_R}px, ${y - LENS_R}px, 0)`;
      }

      const el = document.elementFromPoint(x, y);
      const isOverSeatArea = el?.closest('.seat-grid-container, .realistic-seat-container') !== null;
      document.body.style.cursor = isOverSeatArea ? `url("${MAGNIFIER_CURSOR_URL}"), auto` : '';

      const container = el?.closest('.seat-grid-container') as HTMLElement | null;

      if (activeContainerRef.current && activeContainerRef.current !== container) {
        resetContainer(activeContainerRef.current);
        activeContainerRef.current = null;
      }

      if (!container) {
        setIsOverSeats(prev => (prev ? false : prev));
        setSeatLabel(prev => (prev !== null ? null : prev));
        setStudentName(prev => (prev !== null ? null : prev));
        return;
      }

      setIsOverSeats(prev => (prev ? prev : true));
      activeContainerRef.current = container;

      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const relX = ((x - rect.left) / rect.width) * 100;
        const relY = ((y - rect.top) / rect.height) * 100;
        container.style.transform = `scale(${ZOOM})`;
        container.style.transformOrigin = `${relX}% ${relY}%`;
        container.style.transition = 'transform 0.1s ease-out';
        container.style.zIndex = '50';
      }

      const seatWrapper = el?.closest('[data-seat-number]');
      const nextLabel = seatWrapper?.getAttribute('data-seat-number') ?? null;
      const nextStudent = seatWrapper?.getAttribute('data-student-name') ?? null;
      setSeatLabel(prev => (prev !== nextLabel ? nextLabel : prev));
      setStudentName(prev => (prev !== nextStudent ? nextStudent : prev));
    };

    const handleMouseMove = (e: MouseEvent) => {
      pendingEvent = { x: e.clientX, y: e.clientY };
      if (rafId === null) {
        rafId = requestAnimationFrame(processPointer);
      }
    };

    const handleLeave = () => {
      resetContainer(activeContainerRef.current);
      activeContainerRef.current = null;
      document.body.style.cursor = '';
      setIsOverSeats(false);
      setSeatLabel(null);
      setStudentName(null);
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('blur', handleLeave);
    document.addEventListener('mouseleave', handleLeave);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('blur', handleLeave);
      document.removeEventListener('mouseleave', handleLeave);
      resetContainer(activeContainerRef.current);
      activeContainerRef.current = null;
      document.body.style.cursor = '';
    };
  }, [enabled, resetContainer]);

  if (!enabled || !isOverSeats) return null;

  return (
    <div
      ref={lensRef}
      className="fixed top-0 left-0 pointer-events-none z-[9999] flex items-center justify-center will-change-transform"
      style={{
        transform: `translate3d(${lastCoordsRef.current.x - LENS_R}px, ${lastCoordsRef.current.y - LENS_R}px, 0)`,
        width: LENS_R * 2,
        height: LENS_R * 2,
      }}
    >
      {/* Outer ring */}
      <div
        className="w-full h-full rounded-full flex items-center justify-center relative"
        style={{
          border: '2.5px solid rgba(99,102,241,0.75)',
          background: 'rgba(99,102,241,0.04)',
          boxShadow: '0 0 0 1px rgba(99,102,241,0.15), 0 8px 32px rgba(99,102,241,0.12)',
        }}
      >
        {/* Crosshair lines */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="absolute w-full h-px bg-indigo-400/25" />
          <div className="absolute h-full w-px bg-indigo-400/25" />
        </div>
        {/* Center dot */}
        <div className="absolute w-2 h-2 rounded-full bg-indigo-500/40" />
        {/* Seat & Student label */}
        {seatLabel ? (
          <div
            className="absolute bottom-4 max-w-[155px] px-2.5 py-1 rounded-full text-[11px] font-black font-mono text-indigo-600 dark:text-indigo-300 truncate text-center"
            style={{
              background: 'rgba(255,255,255,0.92)',
              backdropFilter: 'blur(4px)',
              border: '1px solid rgba(99,102,241,0.3)',
              boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
            }}
          >
            #{seatLabel}{studentName ? ` · ${studentName}` : ''}
          </div>
        ) : (
          <span className="absolute bottom-5 text-[10px] font-mono text-indigo-400/60">{ZOOM}x</span>
        )}
      </div>
    </div>
  );
};


