import React from 'react';
import {
  CheckSquare,
  Square,
  PlusCircle,
  Trash2,
  ListMusic,
  RefreshCw,
  X,
  ArrowRight,
  Cpu,
  AlertCircle,
} from 'lucide-react';
import { PendingSyncChange, SyncProgress } from '../types';

interface ReviewSyncModalProps {
  isOpen: boolean;
  pendingChanges: PendingSyncChange[];
  isSyncing: boolean;
  syncProgress: SyncProgress | null;
  syncError: string | null;
  onToggleItem: (id: string) => void;
  onToggleAll: (checked: boolean) => void;
  onRemoveItem: (id: string) => void;
  onConfirmSync: () => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ReviewSyncModal: React.FC<ReviewSyncModalProps> = ({
  isOpen,
  pendingChanges,
  isSyncing,
  syncProgress,
  syncError,
  onToggleItem,
  onToggleAll,
  onRemoveItem,
  onConfirmSync,
  onClose,
}) => {
  if (!isOpen) return null;

  const checkedCount = pendingChanges.filter((c) => c.checked).length;
  const allChecked = pendingChanges.length > 0 && checkedCount === pendingChanges.length;

  const addsCount = pendingChanges.filter((c) => c.checked && c.type === 'add').length;
  const deletesCount = pendingChanges.filter((c) => c.checked && c.type === 'delete').length;
  const playlistDeletesCount = pendingChanges.filter(
    (c) => c.checked && c.type === 'playlist_delete'
  ).length;
  const playlistRenamesCount = pendingChanges.filter(
    (c) => c.checked && c.type === 'playlist_rename'
  ).length;
  const transcodeCount = pendingChanges.filter(
    (c) => c.checked && c.type === 'add' && c.needsTranscode
  ).length;

  const progressPercent =
    syncProgress && syncProgress.total > 0
      ? Math.round((syncProgress.current / syncProgress.total) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#12141b] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-white/[0.02]">
          <div>
            <h2 className="text-lg font-semibold text-white tracking-tight">
              Review Before Sync
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Revise e confirme as alterações antes de gravar no iTunesDB e iTunesSD do iPod
            </p>
          </div>
          {!isSyncing && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Summary Strip */}
        <div className="px-6 py-3 bg-white/[0.02] border-b border-white/5 flex items-center justify-between text-xs">
          <button
            onClick={() => onToggleAll(!allChecked)}
            disabled={isSyncing}
            className="flex items-center gap-2 text-slate-300 hover:text-white transition-colors disabled:opacity-50"
          >
            {allChecked ? (
              <CheckSquare className="w-4 h-4 text-emerald-400" />
            ) : (
              <Square className="w-4 h-4 text-slate-500" />
            )}
            <span>Selecionar tudo ({checkedCount}/{pendingChanges.length})</span>
          </button>

          <div className="flex items-center gap-3 text-slate-400">
            <span className="text-emerald-400 font-medium">+{addsCount} adições</span>
            {transcodeCount > 0 && (
              <span className="text-amber-400 font-medium flex items-center gap-1">
                <Cpu className="w-3.5 h-3.5" />
                {transcodeCount} transcoding
              </span>
            )}
            <span className="text-rose-400 font-medium">-{deletesCount} faixas</span>
            {playlistDeletesCount > 0 && (
              <span className="text-rose-300 font-medium">
                -{playlistDeletesCount} playlists
              </span>
            )}
            {playlistRenamesCount > 0 && (
              <span className="text-amber-300 font-medium">
                {playlistRenamesCount} renomeações
              </span>
            )}
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {pendingChanges.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              Nenhuma alteração pendente na fila.
            </div>
          ) : (
            pendingChanges.map((item) => (
              <div
                key={item.id}
                className={`flex items-center gap-3 p-3 rounded-xl border transition-colors ${
                  item.checked
                    ? 'border-white/10 bg-white/[0.04]'
                    : 'border-white/5 bg-white/[0.01] opacity-55'
                }`}
              >
                <button
                  onClick={() => onToggleItem(item.id)}
                  disabled={isSyncing}
                  className="shrink-0 text-slate-300 hover:text-white disabled:opacity-50"
                >
                  {item.checked ? (
                    <CheckSquare className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-500" />
                  )}
                </button>

                {item.type === 'add' && (
                  <>
                    <PlusCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-100 truncate">
                          {item.title}
                        </span>
                        {item.needsTranscode && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
                            {item.sourceExt.toUpperCase()} → AAC
                          </span>
                        )}
                        {item.targetPlaylistName && (
                          <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 shrink-0">
                            Playlist: {item.targetPlaylistName}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 truncate">
                        {item.artist} • {item.album} • {formatBytes(item.fileSize)}
                      </p>
                    </div>
                  </>
                )}

                {item.type === 'delete' && (
                  <>
                    <Trash2 className="w-4 h-4 text-rose-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-rose-200 line-through truncate">
                          {item.title}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                          Remover do iPod
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 truncate">
                        {item.artist} • {item.ipodPath} • {formatBytes(item.fileSize)}
                      </p>
                    </div>
                  </>
                )}

                {item.type === 'playlist_create' && (
                  <>
                    <ListMusic className="w-4 h-4 text-sky-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-medium text-slate-100">
                        Nova Playlist: {item.name}
                      </span>
                    </div>
                  </>
                )}

                {item.type === 'playlist_rename' && (
                  <>
                    <ListMusic className="w-4 h-4 text-amber-300 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-medium text-slate-100">
                        Renomear playlist: {item.oldName}
                      </span>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
                        <ArrowRight className="h-3 w-3" />
                        {item.newName}
                      </p>
                    </div>
                  </>
                )}

                {item.type === 'playlist_delete' && (
                  <>
                    <Trash2 className="w-4 h-4 text-rose-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-medium text-rose-200">
                        Remover playlist: {item.name}
                      </span>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {item.trackIds.length} faixa(s) serão apagadas do iPod e removidas de
                        outras playlists que as contenham
                      </p>
                    </div>
                  </>
                )}

                {!isSyncing && (
                  <button
                    onClick={() => onRemoveItem(item.id)}
                    title="Descartar item da fila"
                    className="p-1 rounded-md text-slate-500 hover:text-slate-200 hover:bg-white/10"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {syncError && (
          <div
            role="alert"
            className="mx-4 mt-4 flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-xs text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{syncError}</span>
          </div>
        )}

        {/* Progress Bar when syncing */}
        {isSyncing && syncProgress && (
          <div className="px-6 py-3 border-t border-white/10 bg-emerald-950/20">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-emerald-300 font-medium flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                {syncProgress.message}
              </span>
              <span className="text-slate-400 font-mono">{progressPercent}%</span>
            </div>
            <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 bg-white/[0.02] flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            disabled={isSyncing}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            onClick={onConfirmSync}
            disabled={isSyncing || checkedCount === 0}
            className="px-5 py-2 rounded-xl text-sm font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-all flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-emerald-500/20"
          >
            {isSyncing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                Sincronizando...
              </>
            ) : (
              <>
                Confirmar e Gravar no iPod
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
