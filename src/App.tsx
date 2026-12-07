import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  ListMusic,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  Star,
  Trash2,
  UploadCloud,
  Volume2,
  AlertCircle,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { Ipod3D } from './components/Ipod3D';
import { TiltCard } from './components/TiltCard';
import { ReviewSyncModal } from './components/ReviewSyncModal';
import {
  IPOD_COLORS,
  IpodColorId,
  IpodDatabase,
  IpodTrack,
  PendingSyncChange,
  SyncProgress,
} from './types';

function formatDuration(ms: number): string {
  if (!ms || ms <= 0) return '0:00';
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function App() {
  const [connected, setConnected] = useState(false);
  const [justConnected, setJustConnected] = useState(false);
  const [database, setDatabase] = useState<IpodDatabase | null>(null);
  const [ipodColor, setIpodColor] = useState<IpodColorId>('slate');

  const [activeView, setActiveView] = useState<'tracks' | 'albums' | string>('tracks');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTrack, setCurrentTrack] = useState<IpodTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [artworkCache, setArtworkCache] = useState<Record<number, string>>({});

  // Sync queue & modal
  const [pendingChanges, setPendingChanges] = useState<PendingSyncChange[]>([]);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);

  // Toast / Feedback
  const [toast, setToast] = useState<{ type: 'info' | 'success' | 'warn'; text: string } | null>(
    null
  );
  const prevConnectedRef = useRef<boolean>(false);

  const showToast = (type: 'info' | 'success' | 'warn', text: string) => {
    setToast({ type, text });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // Handle connection status updates & trigger 480ms lightning bolt micro-interaction
  const applyStatus = (payload: { connected: boolean; database: IpodDatabase | null }) => {
    const wasConnected = prevConnectedRef.current;
    prevConnectedRef.current = payload.connected;
    setConnected(payload.connected);
    setDatabase(payload.database);

    if (!wasConnected && payload.connected) {
      setJustConnected(true);
      setTimeout(() => setJustConnected(false), 600);
      if (payload.database && payload.database.syncedPlayCountsCount > 0) {
        showToast(
          'success',
          `${payload.database.syncedPlayCountsCount} reproduções sincronizadas do iPod para o computador!`
        );
      }
    }
    if (!payload.connected) {
      setIsPlaying(false);
      if (audioRef.current) audioRef.current.pause();
    }
  };

  useEffect(() => {
    window.shuffleApi.getStatus().then(applyStatus);
    const unsubStatus = window.shuffleApi.onStatusChanged(applyStatus);
    const unsubProgress = window.shuffleApi.onSyncProgress((prog) => {
      setSyncProgress(prog);
    });
    return () => {
      unsubStatus();
      unsubProgress();
    };
  }, []);

  // Load album artwork lazily for all unique albums in the database + current track
  useEffect(() => {
    if (!database || database.tracks.length === 0) return;
    let cancelled = false;

    const loadAlbumArtworks = async () => {
      const seenAlbums = new Set<string>();
      for (const track of database.tracks) {
        if (cancelled) return;
        const albumKey = `${track.album}::${track.artist}`;
        if (seenAlbums.has(albumKey)) continue;
        seenAlbums.add(albumKey);

        if (track.artworkDataUrl || artworkCache[track.id]) continue;

        const dataUrl = await window.shuffleApi.getTrackArtwork(track.fullPath);
        if (cancelled || !dataUrl) continue;

        setArtworkCache((prev) => {
          const next = { ...prev };
          for (const t of database.tracks) {
            if (`${t.album}::${t.artist}` === albumKey) {
              next[t.id] = dataUrl;
            }
          }
          return next;
        });
      }
    };

    loadAlbumArtworks();
    return () => {
      cancelled = true;
    };
  }, [database]);

  const activeArtwork = currentTrack
    ? currentTrack.artworkDataUrl || artworkCache[currentTrack.id]
    : undefined;

  const pendingDeleteIds = useMemo(() => {
    return new Set(
      pendingChanges.filter((c) => c.type === 'delete').map((c) => c.trackId)
    );
  }, [pendingChanges]);

  // Filtered tracks based on active playlist & search
  const displayedTracks = useMemo(() => {
    if (!database) return [];
    let list = database.tracks;

    if (activeView !== 'tracks' && activeView !== 'albums') {
      const pl = database.playlists.find((p) => p.id === activeView);
      if (pl) {
        const idSet = new Set(pl.trackIds);
        list = list.filter((t) => idSet.has(t.id));
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q)
      );
    }

    return list;
  }, [database, activeView, searchQuery]);

  // Group albums for 3D Tilt Album Grid
  const albums = useMemo(() => {
    if (!database) return [];
    const map = new Map<
      string,
      { name: string; artist: string; tracks: IpodTrack[]; artwork?: string }
    >();
    for (const t of database.tracks) {
      const key = `${t.album}::${t.artist}`;
      const existing = map.get(key);
      const art = t.artworkDataUrl || artworkCache[t.id];
      if (existing) {
        existing.tracks.push(t);
        if (!existing.artwork && art) existing.artwork = art;
      } else {
        map.set(key, {
          name: t.album || 'Unknown Album',
          artist: t.artist || 'Unknown Artist',
          tracks: [t],
          artwork: art,
        });
      }
    }
    return Array.from(map.values());
  }, [database, artworkCache]);

  // Audio Playback
  const playTrack = (track: IpodTrack) => {
    const audio = audioRef.current;
    if (!audio) return;

    if (currentTrack?.id === track.id) {
      if (isPlaying) {
        audio.pause();
        setIsPlaying(false);
      } else {
        audio.play();
        setIsPlaying(true);
      }
      return;
    }

    setCurrentTrack(track);
    audio.src = `ipod-media://track?path=${encodeURIComponent(track.fullPath)}`;
    audio.volume = volume;
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => showToast('warn', 'Não foi possível reproduzir este arquivo.'));
  };

  const playNext = () => {
    if (!currentTrack || displayedTracks.length === 0) return;
    const idx = displayedTracks.findIndex((t) => t.id === currentTrack.id);
    const next = displayedTracks[(idx + 1) % displayedTracks.length];
    if (next) playTrack(next);
  };

  const playPrev = () => {
    if (!currentTrack || displayedTracks.length === 0) return;
    const idx = displayedTracks.findIndex((t) => t.id === currentTrack.id);
    const prev =
      displayedTracks[(idx - 1 + displayedTracks.length) % displayedTracks.length];
    if (prev) playTrack(prev);
  };

  const handleRateTrack = async (track: IpodTrack, stars: number) => {
    const rating = stars * 20;
    const res = await window.shuffleApi.updateTrackMeta(track.id, { rating });
    if (res.success && res.database) {
      setDatabase(res.database);
      showToast('success', `Avaliação salva: ${stars} estrela(s) para "${track.title}"`);
    }
  };

  // Add files / folders
  const enqueueInspected = (res: { items: any[]; rejectedFiles: string[] }) => {
    if (res.items.length > 0) {
      setPendingChanges((prev) => [...prev, ...res.items]);
      const transcodeCount = res.items.filter((i) => i.needsTranscode).length;
      showToast(
        'info',
        `${res.items.length} música(s) adicionada(s) à fila${
          transcodeCount > 0 ? ` (${transcodeCount} será(ão) convertida(s) para AAC)` : ''
        }.`
      );
    }
    if (res.rejectedFiles.length > 0) {
      showToast(
        'warn',
        `Arquivos não-áudio ignorados: ${res.rejectedFiles.slice(0, 3).join(', ')}${
          res.rejectedFiles.length > 3 ? '...' : ''
        }`
      );
    }
  };

  const handleSelectFiles = async () => {
    const res = await window.shuffleApi.selectFiles();
    enqueueInspected(res);
  };

  const handleSelectFolder = async () => {
    const res = await window.shuffleApi.selectFolder();
    enqueueInspected(res);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const files = Array.from(e.dataTransfer.files);
    const paths = files
      .map((f) => window.shuffleApi.getPathForFile(f))
      .filter((p) => Boolean(p));
    if (paths.length === 0) return;
    const res = await window.shuffleApi.inspectPaths(paths);
    enqueueInspected(res);
  };

  const handleQueueDelete = (track: IpodTrack) => {
    if (pendingDeleteIds.has(track.id)) {
      setPendingChanges((prev) =>
        prev.filter((c) => !(c.type === 'delete' && c.trackId === track.id))
      );
      return;
    }
    setPendingChanges((prev) => [
      ...prev,
      {
        id: `del-${track.id}-${Date.now()}`,
        type: 'delete',
        checked: true,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        ipodPath: track.ipodPath,
        fileSize: track.fileSize,
      },
    ]);
  };

  const handleConfirmSync = async () => {
    setIsSyncing(true);
    setSyncProgress({
      stage: 'preparing',
      current: 0,
      total: pendingChanges.filter((c) => c.checked).length + 1,
      message: 'Iniciando sincronização segura...',
    });

    const res = await window.shuffleApi.executeSync(pendingChanges);
    setIsSyncing(false);

    if (res.success && res.database) {
      setDatabase(res.database);
      // Remove executed items from queue
      setPendingChanges((prev) => prev.filter((c) => !c.checked));
      setIsReviewOpen(false);
      setSyncProgress(null);
      showToast('success', 'iPod Shuffle sincronizado com sucesso!');
    } else {
      showToast('warn', res.error || 'Falha ao sincronizar com o iPod.');
    }
  };

  const usedBytes = database ? database.totalBytes - database.freeBytes : 0;
  const usedPercent =
    database && database.totalBytes > 0
      ? Math.min(100, Math.round((usedBytes / database.totalBytes) * 100))
      : 0;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0c10] text-slate-100 overflow-hidden">
      {/* Hidden HTML5 Audio Element */}
      <audio
        ref={audioRef}
        onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime || 0)}
        onLoadedMetadata={() => setDuration(audioRef.current?.duration || 0)}
        onEnded={() => {
          setIsPlaying(false);
          playNext();
        }}
      />

      {/* Custom Titlebar */}
      <header className="h-10 shrink-0 px-4 flex items-center justify-between border-b border-white/5 bg-[#0e1016] titlebar-drag">
        <div className="flex items-center gap-3 titlebar-no-drag">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-emerald-400 to-cyan-500 flex items-center justify-center shadow-md shadow-emerald-500/20">
            <Disc3 className="w-3.5 h-3.5 text-slate-950" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-white">
            Shuffle Manager
          </span>
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/5 text-slate-400 border border-white/10">
            X-Ray 4G
          </span>
        </div>

        {/* Connection Status Pill with Apple-style <=500ms Lightning Bolt Micro-Interaction */}
        <div className="flex items-center gap-3 pr-32 titlebar-no-drag">
          <div
            className={`flex items-center gap-2 px-3 py-1 rounded-full text-xs border transition-colors ${
              connected
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span className="font-medium">
              {connected && database
                ? `${database.deviceName} (${database.driveLetter.replace('\\', '')})`
                : 'Aguardando iPod USB...'}
            </span>

            {/* Minimalist Battery Indicator + SVG Lightning Bolt */}
            {connected && (
              <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-emerald-500/25">
                <div className="relative flex items-center justify-center w-5 h-3 rounded-[3px] border border-emerald-400/70 p-[1px]">
                  <div className="w-full h-full bg-emerald-400/25 rounded-[1px]" />
                  <div className="absolute -right-[3px] w-[2px] h-1.5 bg-emerald-400/70 rounded-r-sm" />
                  <svg
                    viewBox="0 0 24 24"
                    className={`w-3 h-3 text-emerald-300 fill-emerald-300 absolute ${
                      justConnected ? 'animate-bolt-connect' : ''
                    }`}
                  >
                    <path d="M13 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13 2Z" />
                  </svg>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => window.shuffleApi.scanNow().then(applyStatus)}
            title="Reescanear portas USB"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* Left Sidebar: 3D iPod / Album Art + Colors + Playlists */}
        <aside className="w-72 shrink-0 border-r border-white/5 bg-[#0e1016]/80 flex flex-col p-4 gap-4 overflow-y-auto">
          {/* Visual Showcase: Album Art (3D Tilt) when available, else Interactive 3D iPod */}
          <div className="rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent p-3 flex flex-col items-center">
            {activeArtwork ? (
              <TiltCard className="w-48 h-48 rounded-xl shadow-2xl border border-white/15">
                <img
                  src={activeArtwork}
                  alt={currentTrack?.album || 'Album Art'}
                  className="w-full h-full object-cover"
                />
              </TiltCard>
            ) : (
              <Ipod3D colorId={ipodColor} isPlaying={isPlaying} connected={connected} size="md" />
            )}

            {/* Official 9 iPod Shuffle 4G Colors */}
            <div className="w-full mt-2 pt-2 border-t border-white/5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium text-slate-400">
                  Cor do iPod Shuffle 4G
                </span>
                <span className="text-[11px] text-slate-300 font-medium">
                  {IPOD_COLORS.find((c) => c.id === ipodColor)?.name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1">
                {IPOD_COLORS.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setIpodColor(c.id)}
                    title={c.name}
                    className={`w-5 h-5 rounded-full transition-transform ${
                      ipodColor === c.id
                        ? 'scale-125 ring-2 ring-white ring-offset-2 ring-offset-[#0e1016]'
                        : 'hover:scale-110 opacity-85 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Storage Bar */}
          {connected && database && (
            <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-slate-400">Armazenamento</span>
                <span className="text-slate-200 font-medium">
                  {formatBytes(database.freeBytes)} livres
                </span>
              </div>
              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 rounded-full"
                  style={{ width: `${usedPercent}%` }}
                />
              </div>
              <p className="text-[10px] text-slate-500 mt-1.5">
                {database.tracks.length} faixas • {formatBytes(usedBytes)} de{' '}
                {formatBytes(database.totalBytes)}
              </p>
            </div>
          )}

          {/* Navigation & Playlists */}
          <div className="space-y-1">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Biblioteca X-Ray
            </p>
            <button
              onClick={() => setActiveView('tracks')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                activeView === 'tracks'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <Music className="w-4 h-4 text-emerald-400" />
              <span>Todas as Músicas</span>
              {database && (
                <span className="ml-auto text-[10px] text-slate-400">
                  {database.tracks.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveView('albums')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                activeView === 'albums'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <LayoutGrid className="w-4 h-4 text-cyan-400" />
              <span>Álbuns (3D Tilt)</span>
            </button>

            <p className="px-2 pt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Playlists do iPod
            </p>
            {database?.playlists
              .filter((p) => !p.isMaster)
              .map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    setActiveView(pl.id);
                    setSearchQuery('');
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                    activeView === pl.id
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <ListMusic className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="truncate">{pl.name}</span>
                  <span className="ml-auto text-[10px] text-slate-500">
                    {pl.trackIds.length}
                  </span>
                </button>
              ))}
          </div>
        </aside>

        {/* Right Main Area (Dropzone) */}
        <main
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleDrop}
          className="flex-1 flex flex-col min-w-0 relative bg-[#0b0c10]"
        >
          {/* Drag & Drop Overlay */}
          {isDraggingOver && (
            <div className="absolute inset-3 z-40 rounded-2xl border-2 border-dashed border-emerald-400 bg-emerald-950/40 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-none">
              <UploadCloud className="w-12 h-12 text-emerald-400 mb-3 animate-bounce" />
              <p className="text-lg font-semibold text-white">
                Solte músicas ou pastas aqui
              </p>
              <p className="text-xs text-emerald-200/80 mt-1">
                Pastas viram Playlists automaticamente • FLAC/OGG são convertidos para AAC
              </p>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="px-6 py-3.5 border-b border-white/5 flex items-center justify-between gap-4">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar música, artista ou álbum..."
                className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleSelectFiles}
                disabled={!connected}
                className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                Adicionar Músicas
              </button>

              <button
                onClick={handleSelectFolder}
                disabled={!connected}
                className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-40"
              >
                <FolderPlus className="w-3.5 h-3.5 text-sky-400" />
                Pasta → Playlist
              </button>

              <button
                onClick={() => setIsReviewOpen(true)}
                disabled={!connected || pendingChanges.length === 0}
                className={`px-4 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
                  pendingChanges.length > 0
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20'
                    : 'bg-white/5 text-slate-500 border border-white/5 cursor-not-allowed'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Review & Sync
                {pendingChanges.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-slate-950/20 text-[11px] font-bold">
                    {pendingChanges.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Toast Banner */}
          {toast && (
            <div
              className={`mx-6 mt-3 px-4 py-2.5 rounded-xl border text-xs flex items-center gap-2.5 ${
                toast.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                  : toast.type === 'warn'
                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                    : 'bg-sky-500/10 border-sky-500/25 text-sky-300'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
          )}

          {/* Content View */}
          <div className="flex-1 overflow-y-auto p-6">
            {!connected ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto">
                <div className="w-56 mb-2">
                  <Ipod3D colorId={ipodColor} connected={false} size="sm" />
                </div>
                <h2 className="text-xl font-semibold text-white">
                  Conecte seu iPod Shuffle via USB
                </h2>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  O Shuffle Manager detecta automaticamente unidades com{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white/10 text-slate-200">
                    iPod_Control
                  </code>{' '}
                  (ex: D:\). Plugue o dispositivo para inspecionar o iTunesDB, ouvir suas
                  faixas e sincronizar playlists com segurança.
                </p>
              </div>
            ) : activeView === 'albums' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
                {albums.map((alb, idx) => (
                  <TiltCard
                    key={`${alb.name}-${idx}`}
                    onClick={() => alb.tracks[0] && playTrack(alb.tracks[0])}
                    className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 cursor-pointer hover:border-white/25 transition-colors"
                  >
                    <div className="aspect-square rounded-xl overflow-hidden bg-gradient-to-br from-slate-800 to-slate-900 mb-3 flex items-center justify-center">
                      {alb.artwork ? (
                        <img
                          src={alb.artwork}
                          alt={alb.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Ipod3D colorId={ipodColor} size="sm" connected={connected} />
                      )}
                    </div>
                    <p className="text-xs font-semibold text-white truncate">{alb.name}</p>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">{alb.artist}</p>
                    <p className="text-[10px] text-slate-500 mt-1">
                      {alb.tracks.length} faixa(s)
                    </p>
                  </TiltCard>
                ))}
              </div>
            ) : displayedTracks.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-500">
                <Music className="w-10 h-10 mb-3 opacity-40" />
                <p className="text-sm font-medium text-slate-300">
                  Nenhuma música encontrada nesta visualização
                </p>
                <p className="text-xs mt-1">
                  Arraste arquivos MP3, M4A, WAV, AIFF, FLAC ou OGG para cá
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                    <th className="py-2.5 pl-2 w-10"></th>
                    <th className="py-2.5">Título</th>
                    <th className="py-2.5">Artista</th>
                    <th className="py-2.5">Álbum</th>
                    <th className="py-2.5">Formato</th>
                    <th className="py-2.5">Duração</th>
                    <th className="py-2.5">Tamanho</th>
                    <th className="py-2.5 text-center">Plays</th>
                    <th className="py-2.5">Avaliação</th>
                    <th className="py-2.5 pr-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04] text-xs">
                  {displayedTracks.map((track) => {
                    const isCurrent = currentTrack?.id === track.id;
                    const markedDelete = pendingDeleteIds.has(track.id);
                    const stars = Math.round((track.rating || 0) / 20);

                    return (
                      <tr
                        key={track.id}
                        className={`group transition-colors ${
                          markedDelete
                            ? 'bg-rose-950/20 opacity-55'
                            : isCurrent
                              ? 'bg-emerald-500/10'
                              : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <td className="py-2.5 pl-2">
                          <button
                            onClick={() => playTrack(track)}
                            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                              isCurrent && isPlaying
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-white/5 text-slate-300 hover:bg-white/15'
                            }`}
                          >
                            {isCurrent && isPlaying ? (
                              <Pause className="w-3.5 h-3.5" />
                            ) : (
                              <Play className="w-3.5 h-3.5 ml-0.5" />
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 font-medium text-slate-100 max-w-[200px] truncate pr-3">
                          <span className={markedDelete ? 'line-through text-rose-300' : ''}>
                            {track.title}
                          </span>
                        </td>
                        <td className="py-2.5 text-slate-400 max-w-[140px] truncate pr-3">
                          {track.artist}
                        </td>
                        <td className="py-2.5 text-slate-400 max-w-[140px] truncate pr-3">
                          {track.album}
                        </td>
                        <td className="py-2.5 text-slate-400 font-mono text-[11px]">
                          {track.fileType} • {track.bitrate}k
                        </td>
                        <td className="py-2.5 text-slate-400 font-mono">
                          {formatDuration(track.durationMs)}
                        </td>
                        <td className="py-2.5 text-slate-400 font-mono">
                          {formatBytes(track.fileSize)}
                        </td>
                        <td className="py-2.5 text-center text-slate-300 font-mono">
                          {track.playCount || 0}
                        </td>
                        <td className="py-2.5">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <button
                                key={s}
                                onClick={() => handleRateTrack(track, s === stars ? 0 : s)}
                                className="p-0.5 hover:scale-110 transition-transform"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    s <= stars
                                      ? 'text-amber-400 fill-amber-400'
                                      : 'text-slate-600 hover:text-slate-400'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 pr-2 text-right">
                          <button
                            onClick={() => handleQueueDelete(track)}
                            title={
                              markedDelete
                                ? 'Cancelar remoção'
                                : 'Marcar para remover na sincronização'
                            }
                            className={`p-1.5 rounded-lg transition-colors ${
                              markedDelete
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'text-slate-500 hover:text-rose-400 hover:bg-rose-500/10'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </main>
      </div>

      {/* Bottom Audio Player Bar */}
      <footer className="h-16 shrink-0 border-t border-white/10 bg-[#0e1016]/95 backdrop-blur-md px-6 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 w-64 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-white/5 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
            {activeArtwork ? (
              <img src={activeArtwork} alt="" className="w-full h-full object-cover" />
            ) : (
              <Disc3 className={`w-5 h-5 text-slate-400 ${isPlaying ? 'animate-spin' : ''}`} />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {currentTrack ? currentTrack.title : 'Nenhuma faixa tocando'}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {currentTrack ? currentTrack.artist : 'Shuffle Manager Player'}
            </p>
          </div>
        </div>

        {/* Controls + Scrubber */}
        <div className="flex-1 max-w-xl flex flex-col items-center gap-1">
          <div className="flex items-center gap-4">
            <button
              onClick={playPrev}
              disabled={!currentTrack}
              className="text-slate-400 hover:text-white disabled:opacity-30"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              onClick={() => currentTrack && playTrack(currentTrack)}
              disabled={!currentTrack}
              className="w-8 h-8 rounded-full bg-white text-slate-950 flex items-center justify-center hover:scale-105 transition-transform disabled:opacity-30"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" />
              )}
            </button>
            <button
              onClick={playNext}
              disabled={!currentTrack}
              className="text-slate-400 hover:text-white disabled:opacity-30"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full flex items-center gap-2 text-[10px] font-mono text-slate-400">
            <span className="w-8 text-right">{formatDuration(currentTime * 1000)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={currentTime}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = val;
                setCurrentTime(val);
              }}
              className="flex-1 accent-emerald-400 h-1 cursor-pointer"
            />
            <span className="w-8">{formatDuration(duration * 1000)}</span>
          </div>
        </div>

        {/* Volume */}
        <div className="flex items-center gap-2 w-36 justify-end">
          <Volume2 className="w-4 h-4 text-slate-400" />
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              if (audioRef.current) audioRef.current.volume = v;
            }}
            className="w-24 accent-emerald-400 h-1 cursor-pointer"
          />
        </div>
      </footer>

      {/* Review Before Sync Modal */}
      <ReviewSyncModal
        isOpen={isReviewOpen}
        pendingChanges={pendingChanges}
        isSyncing={isSyncing}
        syncProgress={syncProgress}
        onToggleItem={(id) =>
          setPendingChanges((prev) =>
            prev.map((c) => (c.id === id ? { ...c, checked: !c.checked } : c))
          )
        }
        onToggleAll={(checked) =>
          setPendingChanges((prev) => prev.map((c) => ({ ...c, checked })))
        }
        onRemoveItem={(id) =>
          setPendingChanges((prev) => prev.filter((c) => c.id !== id))
        }
        onConfirmSync={handleConfirmSync}
        onClose={() => setIsReviewOpen(false)}
      />
    </div>
  );
}

export default App;
