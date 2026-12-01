import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import {
  XCircle,
  Calendar,
  Users,
  Palette,
  Upload,
  FileDown,
  FileSpreadsheet,
  Shuffle,
  Plus,
  Trash2,
  RotateCcw,
  Accessibility,
  Check,
  Sparkles,
  UserCheck,
  Database,
  Download,
  History,
  Save,
} from 'lucide-react';
import {
  ChangeLogEntry,
  ExamGroup,
  ExamSessionInfo,
  RoomLayout,
  SqliteDbStats,
  Student,
} from '../types';
import {
  AssignmentStrategy,
  computeSupervisorsCount,
  GROUP_COLOR_PALETTE,
  GroupMixMode,
} from '../utils/examLogic';

export type PaintTool =
  | { kind: 'toggle' }
  | { kind: 'pmr' }
  | { kind: 'group'; groupId: string };

export type ExamToolsTab = 'session' | 'groups' | 'students' | 'database';

interface ExamToolsModalProps {
  initialTab?: ExamToolsTab;
  onClose: () => void;
  rooms: RoomLayout[];
  activeRoom: RoomLayout;
  totalActiveSeats: number;
  sessionInfo: ExamSessionInfo;
  onUpdateSessionInfo: (next: ExamSessionInfo) => void;
  onToggleRoomStage: (roomId: string) => void;
  onResetDefaultRooms: () => void;
  groups: ExamGroup[];
  onUpdateGroups: (next: ExamGroup[]) => void;
  paintTool: PaintTool;
  onSelectPaintTool: (tool: PaintTool) => void;
  onApplyGroupMix: (groupIds: string[], mode: GroupMixMode, scope: 'active' | 'all') => void;
  onClearSeatGroups: (scope: 'active' | 'all') => void;
  students: Student[];
  assignments: Record<string, Student>;
  assignmentStrategy: AssignmentStrategy;
  onChangeStrategy: (s: AssignmentStrategy) => void;
  onImportStudentsText: (raw: string) => void;
  onReassignStudents: (strategy?: AssignmentStrategy) => void;
  onClearStudents: () => void;
  onExportAttendancePdf: () => void;
  onExportAssignmentsCsv: () => void;
  dbStats: SqliteDbStats | null;
  dbSaving: boolean;
  changeLogs: ChangeLogEntry[];
  onForceSaveDb: () => void;
  onExportSqliteDb: () => void;
  onImportSqliteDb: (file: File) => void;
  onClearChangeLogs: () => void;
}

export const ExamToolsModal: React.FC<ExamToolsModalProps> = ({
  initialTab = 'session',
  onClose,
  rooms,
  activeRoom,
  totalActiveSeats,
  sessionInfo,
  onUpdateSessionInfo,
  onToggleRoomStage,
  onResetDefaultRooms,
  groups,
  onUpdateGroups,
  paintTool,
  onSelectPaintTool,
  onApplyGroupMix,
  onClearSeatGroups,
  students,
  assignments,
  assignmentStrategy,
  onChangeStrategy,
  onImportStudentsText,
  onReassignStudents,
  onClearStudents,
  onExportAttendancePdf,
  onExportAssignmentsCsv,
  dbStats,
  dbSaving,
  changeLogs,
  onForceSaveDb,
  onExportSqliteDb,
  onImportSqliteDb,
  onClearChangeLogs,
}) => {
  const [tab, setTab] = useState<ExamToolsTab>(initialTab);
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedMixGroupIds, setSelectedMixGroupIds] = useState<string[]>(() =>
    groups.slice(0, 2).map(g => g.id)
  );
  const [mixMode, setMixMode] = useState<GroupMixMode>('alternate-seat');
  const [pasteText, setPasteText] = useState('');

  const assignedCount = useMemo(() => Object.keys(assignments).length, [assignments]);

  const supervisorStats = useMemo(() => {
    return rooms.map(room => {
      const active = room.seats.filter(s => s.isActive && !s.isHidden).length;
      return {
        id: room.id,
        name: room.name,
        active,
        supervisors: computeSupervisorsCount(
          active,
          sessionInfo.supervisorRatio,
          sessionInfo.minSupervisors
        ),
      };
    });
  }, [rooms, sessionInfo.supervisorRatio, sessionInfo.minSupervisors]);

  const totalSupervisors = useMemo(
    () => supervisorStats.reduce((sum, r) => sum + r.supervisors, 0),
    [supervisorStats]
  );

  const groupSeatTotals = useMemo(() => {
    const totals = new Map<string, number>();
    let pmrTotal = 0;
    for (const room of rooms) {
      for (const seat of room.seats) {
        if (!seat.isActive || seat.isHidden) continue;
        if (seat.isPmr) pmrTotal++;
        if (seat.groupId) {
          totals.set(seat.groupId, (totals.get(seat.groupId) || 0) + 1);
        }
      }
    }
    return { totals, pmrTotal };
  }, [rooms]);

  const handleAddGroup = () => {
    const name = newGroupName.trim();
    if (!name) return;
    const color = GROUP_COLOR_PALETTE[groups.length % GROUP_COLOR_PALETTE.length];
    const nextGroup: ExamGroup = { id: `grp-${Date.now()}`, name, color };
    onUpdateGroups([...groups, nextGroup]);
    setSelectedMixGroupIds(prev => [...prev, nextGroup.id]);
    setNewGroupName('');
  };

  const handleRenameGroup = (id: string, name: string) => {
    onUpdateGroups(groups.map(g => (g.id === id ? { ...g, name } : g)));
  };

  const handleCycleGroupColor = (id: string) => {
    onUpdateGroups(
      groups.map(g => {
        if (g.id !== id) return g;
        const idx = GROUP_COLOR_PALETTE.indexOf(g.color);
        const nextColor = GROUP_COLOR_PALETTE[(idx + 1) % GROUP_COLOR_PALETTE.length];
        return { ...g, color: nextColor };
      })
    );
  };

  const handleDeleteGroup = (id: string) => {
    onUpdateGroups(groups.filter(g => g.id !== id));
    setSelectedMixGroupIds(prev => prev.filter(x => x !== id));
    if (paintTool.kind === 'group' && paintTool.groupId === id) {
      onSelectPaintTool({ kind: 'toggle' });
    }
  };

  const toggleMixGroup = (id: string) => {
    setSelectedMixGroupIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      if (typeof ev.target?.result === 'string') {
        onImportStudentsText(ev.target.result);
      }
    };
    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  };

  const handleLoadSampleStudents = () => {
    const sampleNames = [
      'ALAMI;Sara;M202601;FM6MD2',
      'BENALI;Youssef;M202602;FM6MD2',
      'CHRAIBI;Salma;M202603;FM6MD3',
      'DAHMANI;Amine;M202604;FM6MD3',
      'EL FASSI;Kenza;M202605;FM6MD2',
      'FILALI;Omar;M202606;FM6MD3',
      'GHARBI;Lina;M202607;FM6MD2',
      'HASSANI;Mehdi;M202608;FM6MD3',
      'IDRISSI;Nour;M202609;FM6MD2',
      'JABRI;Adam;M202610;FM6MD3',
      'KETTANI;Ines;M202611;FM6MD2',
      'LAHLOU;Sami;M202612;FM6MD3',
      'MANSOURI;Aya;M202613;FM6MD2',
      'NACIRI;Rayan;M202614;FM6MD3',
      'OUAZZANI;Hiba;M202615;FM6MD2',
      'QADIRI;Hamza;M202616;FM6MD3',
      'RAHHALI;Meryem;M202617;FM6MD2',
      'SAIDI;Karim;M202618;FM6MD3',
      'TAZI;Yasmine;M202619;FM6MD2',
      'ZIANI;Nabil;M202620;FM6MD3',
    ];
    onImportStudentsText('Nom;Prénom;CNE;Groupe\n' + sampleNames.join('\n'));
  };

  const targetDiff =
    sessionInfo.targetStudents > 0 ? totalActiveSeats - sessionInfo.targetStudents : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-zinc-950/65 backdrop-blur-sm"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 16 }}
        className="relative w-full max-w-3xl max-h-[88vh] flex flex-col bg-[var(--card-bg)] rounded-3xl shadow-2xl border border-[var(--border-color)] overflow-hidden"
      >
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-[var(--border-color)] flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-lg sm:text-xl font-black uppercase italic tracking-tight text-[var(--text-primary)]">
              Simulation & Logistique d&apos;Examen
            </h3>
            <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-secondary)] mt-0.5">
              Session · Surveillants · Groupes Anti-triche · Étudiants & Émargement
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-indigo-500 transition-colors p-1"
            aria-label="Fermer"
          >
            <XCircle className="w-6 h-6" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 pb-0 border-b border-[var(--border-color)] flex gap-2 shrink-0 bg-[var(--bg-main)] overflow-x-auto">
          <button
            onClick={() => setTab('session')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-black uppercase tracking-wider border-b-2 transition-all whitespace-nowrap ${
              tab === 'session'
                ? 'border-indigo-500 text-indigo-500'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Calendar className="w-4 h-4" /> Session & Surveillants
          </button>
          <button
            onClick={() => setTab('groups')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-black uppercase tracking-wider border-b-2 transition-all whitespace-nowrap ${
              tab === 'groups'
                ? 'border-indigo-500 text-indigo-500'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Palette className="w-4 h-4" /> Promotions & PMR
          </button>
          <button
            onClick={() => setTab('students')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-black uppercase tracking-wider border-b-2 transition-all whitespace-nowrap ${
              tab === 'students'
                ? 'border-indigo-500 text-indigo-500'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Users className="w-4 h-4" /> Étudiants & Émargement
            {students.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] bg-indigo-500/20 text-indigo-400">
                {students.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab('database')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-black uppercase tracking-wider border-b-2 transition-all whitespace-nowrap ${
              tab === 'database'
                ? 'border-emerald-500 text-emerald-500'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Database className="w-4 h-4" /> Base SQLite
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-[var(--bg-main)] space-y-5">
          {/* TAB 1: SESSION & SURVEILLANTS */}
          {tab === 'session' && (
            <>
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-4">
                <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-secondary)]">
                  Informations de l&apos;épreuve (affichées dans les PDF)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Matière / Examen
                    </span>
                    <input
                      type="text"
                      value={sessionInfo.title}
                      onChange={e => onUpdateSessionInfo({ ...sessionInfo, title: e.target.value })}
                      placeholder="Ex: Anatomie S3 - FM6MD2"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Date de l&apos;examen
                    </span>
                    <input
                      type="date"
                      value={sessionInfo.date}
                      onChange={e => onUpdateSessionInfo({ ...sessionInfo, date: e.target.value })}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Horaire
                    </span>
                    <input
                      type="text"
                      value={sessionInfo.time}
                      onChange={e => onUpdateSessionInfo({ ...sessionInfo, time: e.target.value })}
                      placeholder="Ex: 08h30 - 10h30"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Durée
                    </span>
                    <input
                      type="text"
                      value={sessionInfo.duration}
                      onChange={e => onUpdateSessionInfo({ ...sessionInfo, duration: e.target.value })}
                      placeholder="Ex: 2h00"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                    />
                  </label>
                </div>
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-4">
                <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-secondary)]">
                  Objectif d&apos;effectif & Calcul des surveillants
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Étudiants à placer (cible)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={sessionInfo.targetStudents || ''}
                      onChange={e =>
                        onUpdateSessionInfo({
                          ...sessionInfo,
                          targetStudents: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      placeholder="0 (désactivé)"
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-sm font-mono font-bold text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      1 surveillant pour N places
                    </span>
                    <input
                      type="number"
                      min={5}
                      max={200}
                      value={sessionInfo.supervisorRatio}
                      onChange={e =>
                        onUpdateSessionInfo({
                          ...sessionInfo,
                          supervisorRatio: Math.max(5, Number(e.target.value) || 25),
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-sm font-mono font-bold text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Minimum par salle active
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={sessionInfo.minSupervisors}
                      onChange={e =>
                        onUpdateSessionInfo({
                          ...sessionInfo,
                          minSupervisors: Math.max(1, Number(e.target.value) || 2),
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-sm font-mono font-bold text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                    />
                  </label>
                </div>

                {targetDiff !== null && (
                  <div
                    className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between ${
                      targetDiff >= 0
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                        : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
                    }`}
                  >
                    <span>
                      Places actives : {totalActiveSeats} / {sessionInfo.targetStudents} candidats
                    </span>
                    <span className="font-mono font-black">
                      {targetDiff >= 0
                        ? `+${targetDiff} place(s) de marge`
                        : `Manque ${Math.abs(targetDiff)} place(s)`}
                    </span>
                  </div>
                )}

                <div className="border-t border-[var(--border-color)] pt-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-[var(--text-secondary)]">
                      Besoins en surveillants par salle
                    </span>
                    <span className="text-xs font-mono font-black text-amber-500">
                      Total : {totalSupervisors} surveillant(s)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {supervisorStats.map(r => (
                      <div
                        key={r.id}
                        className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] flex items-center justify-between text-xs"
                      >
                        <span className="font-bold truncate pr-2 text-[var(--text-primary)]">
                          {r.name}
                        </span>
                        <span
                          className={`font-mono font-black shrink-0 ${
                            r.supervisors > 0 ? 'text-amber-500' : 'text-slate-500'
                          }`}
                        >
                          {r.supervisors}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeRoom.showStage !== false}
                    onChange={() => onToggleRoomStage(activeRoom.id)}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Afficher l&apos;estrade / tableau sur &quot;{activeRoom.name}&quot; (écran & PDF)
                  </span>
                </label>

                <button
                  onClick={onResetDefaultRooms}
                  className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-red-500/30 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white text-[10px] font-black uppercase tracking-wider transition-all shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Réinitialiser les salles
                </button>
              </div>
            </>
          )}

          {/* TAB 2: PROMOTIONS / GROUPES & PMR */}
          {tab === 'groups' && (
            <>
              {/* Paint Tool Quick Select */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-secondary)]">
                    Mode pinceau sur le plan (cliquer ou glisser)
                  </h4>
                  <span className="text-[10px] font-mono text-sky-500 font-bold">
                    {groupSeatTotals.pmrTotal} place(s) PMR
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => onSelectPaintTool({ kind: 'toggle' })}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                      paintTool.kind === 'toggle'
                        ? 'bg-indigo-600 border-indigo-500 text-white shadow'
                        : 'bg-[var(--bg-main)] border-[var(--border-color)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Activer / Désactiver (Normal)
                  </button>
                  <button
                    onClick={() => onSelectPaintTool({ kind: 'pmr' })}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                      paintTool.kind === 'pmr'
                        ? 'bg-sky-600 border-sky-500 text-white shadow'
                        : 'bg-[var(--bg-main)] border-[var(--border-color)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Accessibility className="w-3.5 h-3.5" /> Marqueur PMR / Tiers-temps
                  </button>
                  {groups.map(g => {
                    const selected = paintTool.kind === 'group' && paintTool.groupId === g.id;
                    return (
                      <button
                        key={g.id}
                        onClick={() => onSelectPaintTool({ kind: 'group', groupId: g.id })}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                          selected
                            ? 'text-white shadow'
                            : 'bg-[var(--bg-main)] border-[var(--border-color)] text-[var(--text-primary)]'
                        }`}
                        style={
                          selected
                            ? { backgroundColor: g.color, borderColor: g.color }
                            : undefined
                        }
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/40"
                          style={{ backgroundColor: g.color }}
                        />
                        {g.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Manage Groups */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-3">
                <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-secondary)]">
                  Gérer les promotions / sujets
                </h4>
                <div className="space-y-2">
                  {groups.map(g => {
                    const count = groupSeatTotals.totals.get(g.id) || 0;
                    return (
                      <div
                        key={g.id}
                        className="flex items-center gap-2 p-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]"
                      >
                        <button
                          type="button"
                          onClick={() => handleCycleGroupColor(g.id)}
                          className="w-6 h-6 rounded-lg shrink-0 border border-white/30 shadow-sm hover:scale-110 transition-transform"
                          style={{ backgroundColor: g.color }}
                          title="Changer de couleur"
                        />
                        <input
                          type="text"
                          value={g.name}
                          onChange={e => handleRenameGroup(g.id, e.target.value)}
                          className="flex-1 bg-transparent text-xs font-bold text-[var(--text-primary)] focus:outline-none px-1"
                        />
                        <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-500">
                          {count} pl.
                        </span>
                        <button
                          onClick={() => handleDeleteGroup(g.id)}
                          className="p-1.5 text-slate-500 hover:text-red-500 rounded-lg transition-colors"
                          title="Supprimer ce groupe"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newGroupName}
                    onChange={e => setNewGroupName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleAddGroup();
                    }}
                    placeholder="Nouveau groupe (ex: FM6MD2, Sujet A)..."
                    className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    onClick={handleAddGroup}
                    disabled={!newGroupName.trim()}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black uppercase tracking-wider hover:bg-indigo-500 disabled:opacity-30 transition-all"
                  >
                    <Plus className="w-4 h-4" /> Ajouter
                  </button>
                </div>
              </div>

              {/* Anti-cheat Auto Mix */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-3">
                <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-secondary)] flex items-center gap-2">
                  <Shuffle className="w-4 h-4 text-amber-500" /> Brassage automatique anti-triche
                </h4>
                <div className="flex flex-wrap gap-2">
                  {groups.map(g => {
                    const checked = selectedMixGroupIds.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => toggleMixGroup(g.id)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                          checked
                            ? 'border-indigo-500 bg-indigo-500/15 text-[var(--text-primary)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-secondary)] opacity-60'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: g.color }}
                        />
                        {g.name}
                        {checked && <Check className="w-3.5 h-3.5 text-indigo-500" />}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)] mr-1">
                    Alternance :
                  </span>
                  {(
                    [
                      ['alternate-seat', 'Par place'],
                      ['alternate-col', 'Par colonne'],
                      ['alternate-row', 'Par rangée'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      onClick={() => setMixMode(val)}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-all ${
                        mixMode === val
                          ? 'bg-amber-500 border-amber-400 text-white'
                          : 'bg-[var(--bg-main)] border-[var(--border-color)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    onClick={() => onApplyGroupMix(selectedMixGroupIds, mixMode, 'active')}
                    disabled={selectedMixGroupIds.length === 0}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black uppercase tracking-wider hover:bg-indigo-500 disabled:opacity-30 transition-all"
                  >
                    Brasser &quot;{activeRoom.name}&quot;
                  </button>
                  <button
                    onClick={() => onApplyGroupMix(selectedMixGroupIds, mixMode, 'all')}
                    disabled={selectedMixGroupIds.length === 0}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-wider hover:bg-emerald-500 disabled:opacity-30 transition-all"
                  >
                    Brasser toutes les salles
                  </button>
                  <button
                    onClick={() => onClearSeatGroups('all')}
                    className="px-3.5 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs font-bold text-[var(--text-secondary)] hover:text-red-500 transition-all"
                  >
                    Effacer les couleurs
                  </button>
                </div>
              </div>
            </>
          )}

          {/* TAB 3: STUDENTS & ATTENDANCE */}
          {tab === 'students' && (
            <>
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-secondary)]">
                    Importer une liste d&apos;étudiants (CSV / Excel)
                  </h4>
                  <div className="flex gap-2">
                    <button
                      onClick={handleLoadSampleStudents}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-500 text-[10px] font-black uppercase hover:bg-indigo-500 hover:text-white transition-all"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Charger exemple (20)
                    </button>
                    <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[10px] font-black uppercase hover:bg-indigo-500 cursor-pointer transition-all">
                      <Upload className="w-3.5 h-3.5" /> Fichier CSV
                      <input
                        type="file"
                        accept=".csv,.txt"
                        onChange={handleCsvFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={pasteText}
                    onChange={e => setPasteText(e.target.value)}
                    placeholder={'Coller une liste ici (ex: Nom;Prénom;CNE;Groupe)\nALAMI;Sara;M202601;FM6MD2\nBENALI;Youssef;M202602;FM6MD3'}
                    className="w-full p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                  />
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] text-[var(--text-secondary)]">
                      Séparateurs reconnus : point-virgule (;), virgule (,) ou tabulation (copier-coller Excel).
                    </span>
                    <button
                      onClick={() => {
                        if (!pasteText.trim()) return;
                        onImportStudentsText(pasteText);
                        setPasteText('');
                      }}
                      disabled={!pasteText.trim()}
                      className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-wider hover:bg-emerald-500 disabled:opacity-30 transition-all"
                    >
                      Importer le texte
                    </button>
                  </div>
                </div>
              </div>

              {/* Assignment Status & Strategy */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-emerald-500" />
                    <span className="text-xs font-black uppercase tracking-wider text-[var(--text-primary)]">
                      Affectation : {assignedCount} / {students.length} étudiant(s) placés
                    </span>
                  </div>
                  {students.length > 0 && (
                    <button
                      onClick={onClearStudents}
                      className="text-[10px] font-black uppercase text-red-500 hover:underline"
                    >
                      Vider la liste
                    </button>
                  )}
                </div>

                {students.length > totalActiveSeats && (
                  <div className="px-3.5 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-500">
                    Attention : {students.length - totalActiveSeats} étudiant(s) sans place (seulement{' '}
                    {totalActiveSeats} places actives).
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)] mr-1">
                    Ordre :
                  </span>
                  {(
                    [
                      ['alphabetical', 'Alphabétique'],
                      ['random', 'Aléatoire'],
                      ['group-interleaved', 'Brassé par groupe'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      onClick={() => {
                        onChangeStrategy(val);
                        if (students.length > 0) onReassignStudents(val);
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-all ${
                        assignmentStrategy === val
                          ? 'bg-indigo-600 border-indigo-500 text-white'
                          : 'bg-[var(--bg-main)] border-[var(--border-color)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {students.length > 0 && (
                    <button
                      onClick={() => onReassignStudents()}
                      className="ml-auto px-3.5 py-1.5 rounded-lg bg-emerald-600/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[11px] font-black uppercase hover:bg-emerald-600 hover:text-white transition-all"
                    >
                      Réaffecter
                    </button>
                  )}
                </div>

                {/* Export Actions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-color)]">
                  <button
                    onClick={onExportAttendancePdf}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-rose-600 text-white text-xs font-black uppercase tracking-wider hover:bg-rose-500 shadow-lg shadow-rose-500/20 transition-all"
                  >
                    <FileDown className="w-4 h-4" /> Feuilles d&apos;émargement PDF
                  </button>
                  <button
                    onClick={onExportAssignmentsCsv}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-wider hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 transition-all"
                  >
                    <FileSpreadsheet className="w-4 h-4" /> Exporter Répartition CSV
                  </button>
                </div>
                <p className="text-[10px] text-[var(--text-secondary)] text-center">
                  Les feuilles d&apos;émargement PDF fonctionnent aussi sans liste importée (colonnes Nom & Signature vierges prêtes à imprimer).
                </p>
              </div>
            </>
          )}

          {/* TAB 4: BASE SQLITE & JOURNAL */}
          {tab === 'database' && (
            <>
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        dbStats?.ready
                          ? dbSaving
                            ? 'bg-amber-400 animate-pulse'
                            : 'bg-emerald-500'
                          : 'bg-slate-400 animate-pulse'
                      }`}
                    />
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-primary)]">
                        SQLite WebAssembly · Persistance IndexedDB
                      </h4>
                      <p className="text-[10px] font-mono text-[var(--text-secondary)]">
                        {dbStats?.ready
                          ? `Taille : ${(dbStats.sizeBytes / 1024).toFixed(1)} Ko · Dernière sauvegarde : ${dbStats.lastSavedAt || 'maintenant'}`
                          : 'Initialisation du moteur SQLite...'}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={onForceSaveDb}
                    disabled={!dbStats?.ready || dbSaving}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white text-[10px] font-black uppercase tracking-wider disabled:opacity-40 transition-all"
                  >
                    <Save className="w-3.5 h-3.5" /> {dbSaving ? 'Enregistrement...' : 'Sauvegarder'}
                  </button>
                </div>

                {dbStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {[
                      { label: 'Salles', val: dbStats.roomsCount },
                      { label: 'Sièges actifs', val: `${dbStats.activeSeatsCount}/${dbStats.seatsCount}` },
                      { label: 'Propositions', val: dbStats.proposalsCount },
                      { label: 'Étudiants', val: dbStats.studentsCount },
                      { label: 'Journal', val: dbStats.logsCount },
                    ].map(item => (
                      <div
                        key={item.label}
                        className="p-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-center"
                      >
                        <p className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                          {item.label}
                        </p>
                        <p className="text-sm font-mono font-black text-[var(--text-primary)] mt-0.5">
                          {item.val}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <button
                    onClick={onExportSqliteDb}
                    disabled={!dbStats?.ready}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-600 text-white text-xs font-black uppercase tracking-wider hover:bg-indigo-500 disabled:opacity-30 shadow-lg shadow-indigo-500/20 transition-all"
                  >
                    <Download className="w-4 h-4" /> Exporter fichier .db (SQLite)
                  </button>
                  <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-wider hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 cursor-pointer transition-all">
                    <Upload className="w-4 h-4" /> Importer fichier .db
                    <input
                      type="file"
                      accept=".db,.sqlite,.sqlite3"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (file) onImportSqliteDb(file);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
                <p className="text-[10px] text-[var(--text-secondary)] text-center">
                  Fichier SQLite standard compatible avec DB Browser for SQLite — idéal pour sauvegarder ou transférer toutes vos salles, configurations et étudiants vers un autre PC.
                </p>
              </div>

              {/* Change Log Table */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-secondary)] flex items-center gap-2">
                    <History className="w-4 h-4 text-indigo-500" /> Journal des modifications ({changeLogs.length})
                  </h4>
                  {changeLogs.length > 0 && (
                    <button
                      onClick={onClearChangeLogs}
                      className="text-[10px] font-black uppercase text-slate-500 hover:text-red-500 transition-colors"
                    >
                      Vider le journal
                    </button>
                  )}
                </div>

                {changeLogs.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)] text-center py-6">
                    Aucune modification enregistrée pour le moment.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {changeLogs.map(entry => (
                      <div
                        key={entry.id}
                        className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-500 text-[9px] font-black uppercase tracking-wider mr-2">
                            {entry.action}
                          </span>
                          <span className="text-[var(--text-primary)] font-medium break-words">
                            {entry.details}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-[var(--text-secondary)] shrink-0">
                          {entry.createdAt}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
};
