import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  XCircle,
  Cloud,
  CloudUpload,
  CloudDownload,
  KeyRound,
  Eye,
  EyeOff,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Settings2,
} from 'lucide-react';
import { GitHubSyncConfig } from '../utils/githubSync';

export interface LastSyncMeta {
  savedAt: string;
  savedBy: string;
  note?: string;
  activeSeats?: number;
  roomsCount?: number;
}

interface GitHubSyncModalProps {
  onClose: () => void;
  config: GitHubSyncConfig;
  onUpdateConfig: (next: GitHubSyncConfig) => void;
  isPublishing: boolean;
  isLoading: boolean;
  lastSyncMeta: LastSyncMeta | null;
  syncError: string | null;
  onPublish: (note?: string) => void;
  onLoad: () => void;
}

export const GitHubSyncModal: React.FC<GitHubSyncModalProps> = ({
  onClose,
  config,
  onUpdateConfig,
  isPublishing,
  isLoading,
  lastSyncMeta,
  syncError,
  onPublish,
  onLoad,
}) => {
  const [note, setNote] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const hasToken = config.token.trim().length > 0;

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
        className="relative w-full max-w-2xl max-h-[88vh] flex flex-col bg-[var(--card-bg)] rounded-3xl shadow-2xl border border-[var(--border-color)] overflow-hidden"
      >
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-[var(--border-color)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-sky-500/15 border border-sky-500/30 text-sky-500">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg sm:text-xl font-black uppercase italic tracking-tight text-[var(--text-primary)]">
                Partage & Sync GitHub
              </h3>
              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-secondary)] mt-0.5">
                Sauvegarder ici · Ouvrir et charger sur un autre navigateur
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
          {/* Quick Actions Card */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-4">
            {lastSyncMeta && (
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Dernière sync : {lastSyncMeta.savedAt} par {lastSyncMeta.savedBy}
                    {lastSyncMeta.note ? ` — "${lastSyncMeta.note}"` : ''}
                  </span>
                </div>
                {lastSyncMeta.activeSeats !== undefined && (
                  <span className="font-mono text-[10px] font-black text-emerald-500">
                    {lastSyncMeta.activeSeats} pl. · {lastSyncMeta.roomsCount} salles
                  </span>
                )}
              </div>
            )}

            {syncError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{syncError}</span>
              </div>
            )}

            {/* Publish note */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[var(--text-secondary)]">
                Note de version (optionnelle pour la publication)
              </label>
              <input
                type="text"
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="Ex: Planning final FM6MD2 + FM6MD3 validé"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                onClick={() => {
                  onPublish(note.trim() || undefined);
                  setNote('');
                }}
                disabled={isPublishing || isLoading || !hasToken}
                className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl bg-indigo-600 text-white text-xs font-black uppercase tracking-wider hover:bg-indigo-500 disabled:opacity-40 shadow-lg shadow-indigo-500/20 transition-all"
              >
                <CloudUpload className="w-4 h-4" />
                {isPublishing ? 'Publication...' : 'Publier mon travail'}
              </button>

              <button
                onClick={onLoad}
                disabled={isPublishing || isLoading}
                className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl bg-sky-600 text-white text-xs font-black uppercase tracking-wider hover:bg-sky-500 disabled:opacity-40 shadow-lg shadow-sky-500/20 transition-all"
              >
                <CloudDownload className="w-4 h-4" />
                {isLoading ? 'Chargement...' : 'Charger le travail partagé'}
              </button>
            </div>

            <p className="text-[10px] text-[var(--text-secondary)] text-center">
              <strong>Pour consulter sur un autre navigateur / PC :</strong> aucun token n&apos;est nécessaire, il suffit de cliquer sur <strong>Charger le travail partagé</strong>.
            </p>
          </div>

          {/* Credentials & Author Card */}
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-widest text-[var(--text-secondary)] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-indigo-500" /> Accès de publication (Poste qui sauvegarde)
              </h4>
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-[10px] font-black uppercase text-sky-500 hover:underline"
              >
                Créer un token <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                  Votre nom (affiché aux autres)
                </span>
                <input
                  type="text"
                  value={config.authorName}
                  onChange={e => onUpdateConfig({ ...config, authorName: e.target.value })}
                  placeholder="Ex: Amin"
                  className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-indigo-500"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                  Token GitHub (stocké localement)
                </span>
                <div className="flex items-center rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] focus-within:border-indigo-500 overflow-hidden">
                  <input
                    type={showToken ? 'text' : 'password'}
                    value={config.token}
                    onChange={e => onUpdateConfig({ ...config, token: e.target.value })}
                    placeholder="github_pat_..."
                    className="flex-1 px-3 py-2 bg-transparent text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken(s => !s)}
                    className="px-2.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title={showToken ? 'Masquer' : 'Afficher'}
                  >
                    {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeStudents}
                onChange={e => onUpdateConfig({ ...config, includeStudents: e.target.checked })}
                className="w-4 h-4 accent-indigo-600 rounded"
              />
              <span className="text-xs text-[var(--text-secondary)]">
                Inclure aussi la liste des étudiants importés (désactivé par défaut par confidentialité sur dépôt public)
              </span>
            </label>

            {!hasToken && (
              <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-[11px] text-[var(--text-secondary)] space-y-1">
                <p className="font-bold text-[var(--text-primary)]">
                  Comment créer le token (30 secondes, 1 seule fois) :
                </p>
                <p>1. Clique sur <strong>Créer un token</strong> ci-dessus (Fine-grained token).</p>
                <p>
                  2. Choisis <strong>Only select repositories → {config.repo}</strong>.
                </p>
                <p>
                  3. Dans <strong>Repository permissions → Contents</strong>, sélectionne{' '}
                  <strong>Read and write</strong>, génère le token et colle-le ici.
                </p>
              </div>
            )}

            {/* Advanced repo settings */}
            <div className="border-t border-[var(--border-color)] pt-3">
              <button
                type="button"
                onClick={() => setShowAdvanced(v => !v)}
                className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Settings2 className="w-3.5 h-3.5" />
                {showAdvanced ? 'Masquer paramètres dépôt' : `Dépôt : ${config.owner}/${config.repo} (${config.branch})`}
              </button>

              {showAdvanced && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Propriétaire GitHub
                    </span>
                    <input
                      type="text"
                      value={config.owner}
                      onChange={e => onUpdateConfig({ ...config, owner: e.target.value })}
                      className="px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Nom du dépôt
                    </span>
                    <input
                      type="text"
                      value={config.repo}
                      onChange={e => onUpdateConfig({ ...config, repo: e.target.value })}
                      className="px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Branche de sync
                    </span>
                    <input
                      type="text"
                      value={config.branch}
                      onChange={e => onUpdateConfig({ ...config, branch: e.target.value })}
                      className="px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                      Fichier JSON
                    </span>
                    <input
                      type="text"
                      value={config.filePath}
                      onChange={e => onUpdateConfig({ ...config, filePath: e.target.value })}
                      className="px-3 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-color)] text-xs font-mono text-[var(--text-primary)]"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
