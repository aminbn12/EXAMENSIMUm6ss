import React from 'react';
import { motion } from 'motion/react';
import {
  XCircle,
  Database,
  Download,
  Upload,
  History,
  Save,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { ChangeLogEntry, SqliteDbStats } from '../types';

interface SqliteModalProps {
  onClose: () => void;
  dbStats: SqliteDbStats | null;
  dbSaving: boolean;
  dbError: string | null;
  changeLogs: ChangeLogEntry[];
  onRetryInit: () => void;
  onForceSaveDb: () => void;
  onExportSqliteDb: () => void;
  onImportSqliteDb: (file: File) => void;
  onClearChangeLogs: () => void;
}

export const SqliteModal: React.FC<SqliteModalProps> = ({
  onClose,
  dbStats,
  dbSaving,
  dbError,
  changeLogs,
  onRetryInit,
  onForceSaveDb,
  onExportSqliteDb,
  onImportSqliteDb,
  onClearChangeLogs,
}) => {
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
        className="relative w-full max-w-2xl max-h-[86vh] flex flex-col bg-[var(--card-bg)] rounded-3xl shadow-2xl border border-[var(--border-color)] overflow-hidden"
      >
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-[var(--border-color)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg sm:text-xl font-black uppercase italic tracking-tight text-[var(--text-primary)]">
                Base de Données SQLite
              </h3>
              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-secondary)] mt-0.5">
                Stockage local IndexedDB · Export / Import .db · Journal
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-indigo-500 transition-colors p-1"
            aria-label="Fermer"
          >
            <XCircle className="w-6 h-6" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-[var(--bg-main)] space-y-5">
          {/* Status & Actions Card */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    dbError
                      ? 'bg-red-500'
                      : dbStats?.ready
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
                    {dbError
                      ? 'Erreur de chargement du moteur SQLite'
                      : dbStats?.ready
                        ? `Taille : ${(dbStats.sizeBytes / 1024).toFixed(1)} Ko · Dernière sauvegarde : ${dbStats.lastSavedAt || 'maintenant'}`
                        : 'Initialisation du moteur SQLite...'}
                  </p>
                </div>
              </div>

              {dbError ? (
                <button
                  onClick={onRetryInit}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-500 hover:bg-amber-500 hover:text-white text-[10px] font-black uppercase tracking-wider transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Réessayer
                </button>
              ) : (
                <button
                  onClick={onForceSaveDb}
                  disabled={!dbStats?.ready || dbSaving}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white text-[10px] font-black uppercase tracking-wider disabled:opacity-40 transition-all"
                >
                  <Save className="w-3.5 h-3.5" /> {dbSaving ? 'Enregistrement...' : 'Sauvegarder'}
                </button>
              )}
            </div>

            {dbError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{dbError}</span>
              </div>
            )}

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
                <Download className="w-4 h-4" /> Exporter fichier .db
              </button>
              <label
                className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 text-white text-xs font-black uppercase tracking-wider hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 transition-all ${
                  dbStats?.ready ? 'cursor-pointer' : 'opacity-30 pointer-events-none'
                }`}
              >
                <Upload className="w-4 h-4" /> Importer fichier .db
                <input
                  type="file"
                  accept=".db,.sqlite,.sqlite3"
                  disabled={!dbStats?.ready}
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
              Toutes vos modifications sont sauvegardées automatiquement dans cette base SQLite. Exportez le fichier .db pour archiver ou transférer vers un autre poste.
            </p>
          </div>

          {/* Change Log */}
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
              <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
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
        </div>
      </motion.div>
    </div>
  );
};
