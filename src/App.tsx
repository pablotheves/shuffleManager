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
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Bell,
  Pencil,
  X,
} from 'lucide-react';
import { Ipod3D } from './components/Ipod3D';
import { TiltCard } from './components/TiltCard';
import { AlbumArtworkEditorModal } from './components/AlbumArtworkEditorModal';
import { AlbumRecommendationsModal } from './components/AlbumRecommendationsModal';
import { ReviewSyncModal } from './components/ReviewSyncModal';
import {
  IPOD_COLORS,
  IpodColorId,
  IpodDatabase,
  IpodPlaylist,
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

function getIpodColorStorageKey(deviceName: string): string {
  return `shuffle-manager:ipod-color:${deviceName.trim().toLowerCase()}`;
}

function isIpodColorId(value: string | null): value is IpodColorId {
  return IPOD_COLORS.some((color) => color.id === value);
}

function normalizeMetadataText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function getPlaylistDeleteKey(
  playlist:
    | Pick<IpodPlaylist, 'id' | 'name' | 'trackIds'>
    | { playlistId: string; name: string; trackIds: number[] }
): string {
  return JSON.stringify([
    'playlistId' in playlist ? playlist.playlistId : playlist.id,
    playlist.name,
    Array.from(new Set(playlist.trackIds)).sort((a, b) => a - b),
  ]);
}

function getQueuedPlaylistRename(
  playlist: Pick<IpodPlaylist, 'id' | 'name' | 'trackIds'>,
  changes: PendingSyncChange[]
): Extract<PendingSyncChange, { type: 'playlist_rename' }> | undefined {
  const playlistKey = getPlaylistDeleteKey(playlist);
  return changes.find(
    (change): change is Extract<PendingSyncChange, { type: 'playlist_rename' }> =>
      change.type === 'playlist_rename' &&
      getPlaylistDeleteKey({
        playlistId: change.playlistId,
        name: change.oldName,
        trackIds: change.trackIds,
      }) === playlistKey
  );
}

export function App() {
  const [connected, setConnected] = useState(false);
  const [justConnected, setJustConnected] = useState(false);
  const [database, setDatabase] = useState<IpodDatabase | null>(null);
  const [ipodColor, setIpodColor] = useState<IpodColorId>('slate');

  const [activeView, setActiveView] = useState<'tracks' | 'albums' | 'playlist'>('tracks');
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null);
  const [albumCarouselIndex, setAlbumCarouselIndex] = useState(0);
  const [selectedPlaylistIndex, setSelectedPlaylistIndex] = useState<number | null>(null);
  const [isEditingPlaylistName, setIsEditingPlaylistName] = useState(false);
  const [playlistNameDraft, setPlaylistNameDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const albumSwipeStartX = useRef<number | null>(null);
  const albumDragRef = useRef<{
    startX: number;
    lastSteps: number;
    moved: boolean;
    captureTarget: HTMLElement;
  } | null>(null);
  const suppressAlbumClickRef = useRef(false);
  const [isDraggingCarousel, setIsDraggingCarousel] = useState(false);

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTrack, setCurrentTrack] = useState<IpodTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [artworkCache, setArtworkCache] = useState<Record<number, string>>({});
  const [customArtworkCache, setCustomArtworkCache] = useState<Record<string, string>>({});
  const [isAlbumArtworkEditorOpen, setIsAlbumArtworkEditorOpen] = useState(false);
  const [isAlbumRecommendationsOpen, setIsAlbumRecommendationsOpen] = useState(false);

  // Sync queue & modal
  const [pendingChanges, setPendingChanges] = useState<PendingSyncChange[]>([]);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [isDuplicateReviewOpen, setIsDuplicateReviewOpen] = useState(false);
  const [isStorageDetailsOpen, setIsStorageDetailsOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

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

  useEffect(() => {
    const deviceName = database?.deviceName.trim();
    if (!deviceName) return;

    try {
      const savedColor = localStorage.getItem(getIpodColorStorageKey(deviceName));
      setIpodColor(isIpodColorId(savedColor) ? savedColor : 'slate');
    } catch {
      showToast('warn', 'Não foi possível carregar a cor salva deste iPod.');
    }
  }, [database?.deviceName]);

  const handleIpodColorChange = (colorId: IpodColorId) => {
    setIpodColor(colorId);
    const deviceName = database?.deviceName.trim();
    if (!deviceName) return;

    try {
      localStorage.setItem(getIpodColorStorageKey(deviceName), colorId);
    } catch {
      showToast('warn', `Não foi possível salvar a cor para ${deviceName}.`);
    }
  };

  // Handle connection status updates & trigger 480ms lightning bolt micro-interaction
  const applyStatus = (payload: { connected: boolean; database: IpodDatabase | null }) => {
    const wasConnected = prevConnectedRef.current;
    prevConnectedRef.current = payload.connected;
    setConnected(payload.connected);
    setDatabase(payload.database);

    if (!wasConnected && payload.connected) {
      setJustConnected(true);
      setTimeout(() => setJustConnected(false), 2600);
      if (payload.database && payload.database.syncedPlayCountsCount > 0) {
        showToast(
          'success',
          `${payload.database.syncedPlayCountsCount} reproduções sincronizadas do iPod para o computador!`
        );
      } else {
        showToast('success', 'iPod conectado com sucesso!');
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

  useEffect(() => {
    if (!database) {
      setCustomArtworkCache({});
      return;
    }

    let cancelled = false;
    const albumsByKey = new Map<string, { album: string; artist: string }>();
    for (const track of database.tracks) {
      const album = track.album || 'Unknown Album';
      const artist = track.artist || 'Unknown Artist';
      const key = `${album}::${artist}`;
      if (!albumsByKey.has(key)) {
        albumsByKey.set(key, { album, artist });
      }
    }

    Promise.all(
      Array.from(albumsByKey.entries()).map(async ([key, album]) => [
        key,
        await window.shuffleApi.getAlbumArtwork(album.album, album.artist),
      ] as const)
    )
      .then((entries) => {
        if (cancelled) return;
        const savedArtwork = Object.fromEntries(
          entries.filter((entry): entry is [string, string] => Boolean(entry[1]))
        );
        setCustomArtworkCache((previous) => ({ ...savedArtwork, ...previous }));
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          showToast(
            'warn',
            error instanceof Error ? error.message : 'Falha ao carregar capas personalizadas.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [database]);

  // Load embedded artwork lazily for all unique albums in the database.
  useEffect(() => {
    if (!database || database.tracks.length === 0) {
      return;
    }
    let cancelled = false;

    const loadAlbumArtworks = async () => {
      const tracksByAlbum = new Map<string, IpodTrack[]>();
      for (const track of database.tracks) {
        const albumKey = `${track.album || 'Unknown Album'}::${track.artist || 'Unknown Artist'}`;
        const albumTracks = tracksByAlbum.get(albumKey) || [];
        albumTracks.push(track);
        tracksByAlbum.set(albumKey, albumTracks);
      }

      for (const albumTracks of tracksByAlbum.values()) {
        if (cancelled) return;
        const albumKey = `${albumTracks[0].album || 'Unknown Album'}::${albumTracks[0].artist || 'Unknown Artist'}`;
        if (customArtworkCache[albumKey]) continue;

        const cachedTrack = albumTracks.find(
          (track) => track.artworkDataUrl || artworkCache[track.id]
        );
        let artwork =
          cachedTrack?.artworkDataUrl ||
          (cachedTrack ? artworkCache[cachedTrack.id] : undefined);

        if (!artwork) {
          for (const track of albumTracks) {
            artwork = await window.shuffleApi.getTrackArtwork(track.fullPath);
            if (artwork || cancelled) break;
          }
        }
        if (cancelled) return;
        if (!artwork) continue;

        setArtworkCache((prev) => {
          const next = { ...prev };
          for (const track of albumTracks) {
            if (!track.artworkDataUrl) next[track.id] = artwork;
          }
          return next;
        });
      }
    };

    loadAlbumArtworks()
      .catch((error: unknown) => {
        if (!cancelled) {
          showToast(
            'warn',
            error instanceof Error ? error.message : 'Falha ao carregar capas de álbum.'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [database, customArtworkCache]);

  const activeArtwork = currentTrack
    ? customArtworkCache[
        `${currentTrack.album || 'Unknown Album'}::${currentTrack.artist || 'Unknown Artist'}`
      ] ||
      currentTrack.artworkDataUrl ||
      artworkCache[currentTrack.id]
    : undefined;

  const pendingDeleteIds = useMemo(() => {
    return new Set(
      pendingChanges.filter((c) => c.type === 'delete').map((c) => c.trackId)
    );
  }, [pendingChanges]);
  const pendingPlaylistDeleteIds = useMemo(
    () =>
      new Set(
        pendingChanges
          .filter((change) => change.type === 'playlist_delete')
          .map(getPlaylistDeleteKey)
      ),
    [pendingChanges]
  );

  // Group tracks by album for the album carousel and artwork view.
  const albums = useMemo(() => {
    if (!database) return [];
    const map = new Map<
      string,
      { key: string; name: string; artist: string; tracks: IpodTrack[]; artwork?: string }
    >();
    for (const t of database.tracks) {
      const name = t.album || 'Unknown Album';
      const artist = t.artist || 'Unknown Artist';
      const key = `${name}::${artist}`;
      const existing = map.get(key);
      const art =
        customArtworkCache[key] || t.artworkDataUrl || artworkCache[t.id];
      if (existing) {
        existing.tracks.push(t);
        if (!existing.artwork && art) existing.artwork = art;
      } else {
        map.set(key, {
          key,
          name,
          artist,
          tracks: [t],
          artwork: art,
        });
      }
    }
    return Array.from(map.values());
  }, [database, artworkCache, customArtworkCache]);
  const selectedAlbum = albums.find((album) => album.key === selectedAlbumKey);

  const duplicateGroups = useMemo(() => {
    if (!database) return [];
    const groups = new Map<string, IpodTrack[]>();
    for (const track of database.tracks) {
      const title = normalizeMetadataText(track.title);
      const artist = normalizeMetadataText(track.artist);
      if (!title || !artist) continue;
      const key = `${title}::${artist}`;
      const matchingTracks = groups.get(key) || [];
      matchingTracks.push(track);
      groups.set(key, matchingTracks);
    }
    return Array.from(groups.entries())
      .filter(([, tracks]) => tracks.length > 1)
      .map(([key, tracks]) => ({
        key,
        title: tracks[0].title,
        artist: tracks[0].artist,
        tracks,
      }));
  }, [database]);
  const hasDuplicateAttention = duplicateGroups.length > 0;
  const ownedAlbumsForRecommendations = useMemo(() => {
    const albums = new Map<string, { title: string; artist: string }>();
    for (const track of database?.tracks || []) {
      const title = track.album || 'Unknown Album';
      const artist = track.artist || 'Unknown Artist';
      if (
        normalizeMetadataText(title) === 'unknown album' ||
        normalizeMetadataText(artist) === 'unknown artist'
      ) {
        continue;
      }
      const key = `${normalizeMetadataText(title)}::${normalizeMetadataText(artist)}`;
      if (!albums.has(key)) albums.set(key, { title, artist });
    }
    return Array.from(albums.values());
  }, [database]);

  const storageByFormat = useMemo(() => {
    const totals = new Map<string, number>();
    for (const track of database?.tracks || []) {
      totals.set(track.fileType, (totals.get(track.fileType) || 0) + track.fileSize);
    }
    return Array.from(totals, ([format, bytes]) => ({ format, bytes })).sort(
      (a, b) => b.bytes - a.bytes
    );
  }, [database]);

  const storageByAlbum = useMemo(
    () =>
      albums
        .map((album) => ({
          key: album.key,
          name: album.name,
          artist: album.artist,
          bytes: album.tracks.reduce((total, track) => total + track.fileSize, 0),
        }))
        .sort((a, b) => b.bytes - a.bytes),
    [albums]
  );

  const audioLibraryBytes = storageByFormat.reduce((total, entry) => total + entry.bytes, 0);
  const duplicateTrackCount = duplicateGroups.reduce(
    (total, group) => total + group.tracks.length,
    0
  );

  useEffect(() => {
    if (albums.length === 0) {
      setAlbumCarouselIndex(0);
    } else if (albumCarouselIndex >= albums.length) {
      setAlbumCarouselIndex(albums.length - 1);
    }
  }, [albums.length, albumCarouselIndex]);

  const moveAlbumCarousel = (direction: number) => {
    if (albums.length < 2) return;
    setAlbumCarouselIndex(
      (index) => ((index + direction) % albums.length + albums.length) % albums.length
    );
  };

  // Filtered tracks based on active playlist, selected album & search
  const displayedTracks = useMemo(() => {
    if (!database) return [];
    let list = database.tracks;

    if (activeView === 'albums' && selectedAlbumKey) {
      const selectedAlbum = albums.find((album) => album.key === selectedAlbumKey);
      list = selectedAlbum
        ? [...selectedAlbum.tracks].sort((a, b) => a.trackNumber - b.trackNumber)
        : [];
    } else if (activeView === 'playlist') {
      const playlists = database.playlists.filter((playlist) => !playlist.isMaster);
      const pl =
        selectedPlaylistIndex === null ? undefined : playlists[selectedPlaylistIndex];
      if (pl) {
        const idSet = new Set(pl.trackIds);
        list = list.filter((t) => idSet.has(t.id));
      } else {
        list = [];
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
  }, [database, activeView, selectedAlbumKey, selectedPlaylistIndex, searchQuery, albums]);

  const userPlaylists = database?.playlists.filter((playlist) => !playlist.isMaster) ?? [];
  const selectedPlaylist =
    selectedPlaylistIndex === null ? undefined : userPlaylists[selectedPlaylistIndex];
  const selectedPlaylistRename = selectedPlaylist
    ? getQueuedPlaylistRename(selectedPlaylist, pendingChanges)
    : undefined;
  const selectedPlaylistDisplayName =
    selectedPlaylistRename?.newName ?? selectedPlaylist?.name ?? '';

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

  const handleQueuePlaylistDelete = (playlist: IpodPlaylist) => {
    const playlistKey = getPlaylistDeleteKey(playlist);
    const queuedRename = getQueuedPlaylistRename(playlist, pendingChanges);
    const queuedDelete = pendingChanges.find(
      (change) => change.type === 'playlist_delete' && getPlaylistDeleteKey(change) === playlistKey
    );
    if (queuedDelete) {
      setPendingChanges((prev) => prev.filter((change) => change.id !== queuedDelete.id));
      showToast('info', `Remoção da playlist "${playlist.name}" cancelada.`);
      return;
    }

    const trackIds = Array.from(new Set(playlist.trackIds));
    setPendingChanges((prev) => [
      ...prev.filter((change) => change.id !== queuedRename?.id),
      {
        id: `del-playlist-${playlist.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'playlist_delete',
        checked: true,
        playlistId: playlist.id,
        name: playlist.name,
        trackIds,
      },
    ]);
    showToast(
      'warn',
      `"${playlist.name}" e ${trackIds.length} música(s) marcadas para remoção. Revise antes de sincronizar.${
        queuedRename ? ' A renomeação pendente foi descartada.' : ''
      }`
    );
  };

  const handleStartPlaylistRename = () => {
    if (!selectedPlaylist || pendingPlaylistDeleteIds.has(getPlaylistDeleteKey(selectedPlaylist))) {
      showToast('warn', 'Cancele a remoção pendente antes de renomear esta playlist.');
      return;
    }
    setPlaylistNameDraft(selectedPlaylistDisplayName);
    setIsEditingPlaylistName(true);
  };

  const handleSavePlaylistRename = () => {
    if (!selectedPlaylist) return;
    const newName = playlistNameDraft.trim();
    if (!newName || newName.length > 100) {
      showToast('warn', 'O nome da playlist deve ter entre 1 e 100 caracteres.');
      return;
    }

    const playlistKey = getPlaylistDeleteKey(selectedPlaylist);
    const queuedRename = getQueuedPlaylistRename(selectedPlaylist, pendingChanges);
    if (newName === selectedPlaylist.name) {
      if (queuedRename) {
        setPendingChanges((changes) => changes.filter((change) => change.id !== queuedRename.id));
        showToast('info', 'Renomeação da playlist removida da fila.');
      }
      setIsEditingPlaylistName(false);
      return;
    }

    if (pendingPlaylistDeleteIds.has(playlistKey)) {
      showToast('warn', 'Cancele a remoção pendente antes de renomear esta playlist.');
      return;
    }

    const hasNameConflict = userPlaylists.some(
      (playlist) =>
        getPlaylistDeleteKey(playlist) !== playlistKey &&
        playlist.name.trim().toLowerCase() === newName.toLowerCase()
    );
    const hasQueuedNameConflict = pendingChanges.some(
      (change) =>
        (change.type === 'playlist_create' && change.name.toLowerCase() === newName.toLowerCase()) ||
        (change.type === 'playlist_rename' &&
          getPlaylistDeleteKey({
            playlistId: change.playlistId,
            name: change.oldName,
            trackIds: change.trackIds,
          }) !== playlistKey &&
          change.newName.toLowerCase() === newName.toLowerCase())
    );
    if (hasNameConflict || hasQueuedNameConflict) {
      showToast('warn', 'Já existe uma playlist com esse nome.');
      return;
    }

    setPendingChanges((changes) => {
      const currentRename = getQueuedPlaylistRename(selectedPlaylist, changes);
      if (currentRename) {
        return changes.map((change) =>
          change.id === currentRename.id ? { ...currentRename, newName } : change
        );
      }
      return [
        ...changes,
        {
          id: `rename-playlist-${selectedPlaylist.id}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 7)}`,
          type: 'playlist_rename',
          checked: true,
          playlistId: selectedPlaylist.id,
          oldName: selectedPlaylist.name,
          newName,
          trackIds: [...selectedPlaylist.trackIds],
        },
      ];
    });
    setIsEditingPlaylistName(false);
    showToast('info', `Renomeação para "${newName}" adicionada. Revise e sincronize para aplicar.`);
  };

  const handleConfirmSync = async () => {
    if (!pendingChanges.some((change) => change.checked)) return;

    const playlistAtSyncStart = activeView === 'playlist' ? selectedPlaylist : undefined;
    const playlistRenameAtSyncStart = playlistAtSyncStart
      ? getQueuedPlaylistRename(playlistAtSyncStart, pendingChanges)
      : undefined;
    const removesCurrentTrack =
      currentTrack &&
      pendingChanges.some((change) => {
        if (!change.checked) return false;
        if (change.type === 'delete') return change.trackId === currentTrack.id;
        return change.type === 'playlist_delete' && change.trackIds.includes(currentTrack.id);
      });
    if (removesCurrentTrack) {
      audioRef.current?.pause();
      audioRef.current?.removeAttribute('src');
      audioRef.current?.load();
      setCurrentTrack(null);
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
    }
    setIsSyncing(true);
    setSyncProgress({
      stage: 'preparing',
      current: 0,
      total: pendingChanges.filter((c) => c.checked).length + 1,
      message: 'Iniciando sincronização segura...',
    });
    setSyncError(null);

    try {
      const res = await window.shuffleApi.executeSync(pendingChanges);
      if (!res.success || !res.database) {
        const message = res.error || 'Falha ao sincronizar com o iPod.';
        setSyncError(message);
        setSyncProgress(null);
        showToast('warn', message);
        return;
      }

      setDatabase(res.database);
      if (activeView === 'playlist') {
        const nextPlaylists = res.database.playlists.filter((playlist) => !playlist.isMaster);
        const nextSelectedIndex = nextPlaylists.findIndex(
          (playlist) =>
            playlist.id === playlistAtSyncStart?.id &&
            playlist.name ===
              (playlistRenameAtSyncStart?.newName ?? playlistAtSyncStart?.name)
        );
        if (nextSelectedIndex < 0) {
          setActiveView('tracks');
          setSelectedPlaylistIndex(null);
        } else {
          setSelectedPlaylistIndex(nextSelectedIndex);
        }
      }
      // Remove executed items from queue
      setPendingChanges((prev) => prev.filter((c) => !c.checked));
      setIsReviewOpen(false);
      setSyncProgress(null);
      setSyncError(null);
      showToast('success', 'iPod Shuffle sincronizado com sucesso!');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Falha inesperada ao sincronizar com o iPod.';
      setSyncError(message);
      setSyncProgress(null);
      showToast('warn', message);
    } finally {
      setIsSyncing(false);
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
                {justConnected && (
                  <span
                    className="connection-confirmation"
                    role="status"
                    aria-label="iPod conectado"
                  >
                    <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                    <span>Conectado</span>
                  </span>
                )}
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
          {/* Visual Showcase: selected album artwork, current track artwork, or the iPod */}
          <div className="rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent p-3 flex flex-col items-center">
            {selectedAlbum ? (
              <>
                <div className="group relative h-48 w-48 overflow-hidden rounded-xl border border-white/15 bg-white/5 shadow-2xl">
                  {selectedAlbum.artwork ? (
                    <img
                      src={selectedAlbum.artwork}
                      alt={`Capa de ${selectedAlbum.name}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Disc3 className="h-16 w-16 text-slate-500" />
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={`Editar capa de ${selectedAlbum.name}`}
                    title="Editar capa do álbum"
                    onClick={() => setIsAlbumArtworkEditorOpen(true)}
                    className="absolute right-2 top-2 rounded-lg border border-white/15 bg-black/65 p-2 text-white opacity-80 shadow-lg transition hover:bg-black/85 hover:opacity-100"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2 w-full text-center">
                  <p className="truncate text-xs font-medium text-white">{selectedAlbum.name}</p>
                  <p className="truncate text-[11px] text-slate-400">{selectedAlbum.artist}</p>
                </div>
              </>
            ) : activeArtwork && !justConnected ? (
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

            {activeView === 'tracks' && (
              <>
                {/* Official 9 iPod Shuffle 4G Colors */}
                <div className="w-full mt-2 pt-2 border-t border-white/5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-medium text-slate-400">Cor do iPod</span>
                    <span className="text-[11px] text-slate-300 font-medium">
                      {IPOD_COLORS.find((c) => c.id === ipodColor)?.name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    {IPOD_COLORS.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => handleIpodColorChange(c.id)}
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
                  <p
                    className="mt-2 truncate text-[10px] text-slate-500"
                    title={
                      database
                        ? `A cor será lembrada para ${database.deviceName}`
                        : 'Conecte um iPod para salvar a cor pelo nome'
                    }
                  >
                    {database
                      ? `Cor lembrada para ${database.deviceName}`
                      : 'Conecte um iPod para salvar a cor pelo nome'}
                  </p>
                </div>
              </>
            )}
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
              <button
                type="button"
                aria-expanded={isStorageDetailsOpen}
                onClick={() => setIsStorageDetailsOpen((open) => !open)}
                className="mt-2 flex w-full items-center justify-between border-t border-white/5 pt-2 text-[11px] text-slate-400 transition-colors hover:text-white"
              >
                <span>Detalhar biblioteca</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    isStorageDetailsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {isStorageDetailsOpen && (
                <div className="mt-3 space-y-3">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-slate-500">Arquivos de música</span>
                    <span className="font-medium text-slate-300">
                      {formatBytes(audioLibraryBytes)}
                    </span>
                  </div>
                  <div>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Por formato
                    </p>
                    <div className="space-y-2">
                      {storageByFormat.map((entry) => (
                        <div key={entry.format}>
                          <div className="mb-1 flex justify-between text-[10px]">
                            <span className="text-slate-400">{entry.format}</span>
                            <span className="text-slate-500">{formatBytes(entry.bytes)}</span>
                          </div>
                          <div className="h-1 overflow-hidden rounded-full bg-white/5">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                              style={{
                                width: `${
                                  audioLibraryBytes > 0
                                    ? (entry.bytes / audioLibraryBytes) * 100
                                    : 0
                                }%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Por álbum
                    </p>
                    <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                      {storageByAlbum.map((album) => (
                        <div key={album.key}>
                          <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
                            <span
                              className="min-w-0 truncate text-slate-400"
                              title={`${album.name} · ${album.artist}`}
                            >
                              {album.name} <span className="text-slate-600">· {album.artist}</span>
                            </span>
                            <span className="shrink-0 text-slate-500">
                              {formatBytes(album.bytes)}
                            </span>
                          </div>
                          <div className="h-1 overflow-hidden rounded-full bg-white/5">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-violet-400 to-cyan-400"
                              style={{
                                width: `${
                                  audioLibraryBytes > 0
                                    ? (album.bytes / audioLibraryBytes) * 100
                                    : 0
                                }%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <p className="text-[9px] leading-relaxed text-slate-600">
                    O detalhamento usa o tamanho informado nas faixas; o uso total inclui outros
                    arquivos do iPod.
                  </p>
                </div>
              )}
            </div>
          )}

          {connected && database && (
            <button
              type="button"
              onClick={() => setIsAlbumRecommendationsOpen(true)}
              disabled={ownedAlbumsForRecommendations.length === 0}
              className="flex w-full items-center gap-3 rounded-xl border border-amber-400/15 bg-gradient-to-r from-amber-400/[0.08] to-white/[0.02] p-3 text-left transition-colors hover:border-amber-300/30 hover:from-amber-400/[0.12] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="rounded-lg bg-amber-300/10 p-2 text-amber-300">
                <Sparkles className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-slate-200">
                  Sugestões de álbuns
                </span>
                <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                  Descubra artistas parecidos com sua biblioteca
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
            </button>
          )}

          {/* Navigation & Playlists */}
          <div className="space-y-1">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Biblioteca X-Ray
            </p>
            <button
              onClick={() => {
                setActiveView('tracks');
                setSelectedAlbumKey(null);
                setSelectedPlaylistIndex(null);
              }}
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
              onClick={() => {
                setActiveView('albums');
                setSelectedAlbumKey(null);
                setSelectedPlaylistIndex(null);
              }}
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
              .map((pl, index) => {
                const queuedRename = getQueuedPlaylistRename(pl, pendingChanges);
                const displayName = queuedRename?.newName ?? pl.name;
                return (
                  <div
                    key={`${pl.id}-${index}`}
                    className={`flex items-center gap-1 rounded-xl transition-colors ${
                      activeView === 'playlist' && selectedPlaylistIndex === index
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                        : 'text-slate-400 hover:bg-white/5 hover:text-white'
                    } ${
                      pendingPlaylistDeleteIds.has(getPlaylistDeleteKey(pl))
                        ? 'opacity-55'
                        : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingPlaylistName(false);
                        setActiveView('playlist');
                        setSelectedPlaylistIndex(index);
                        setSelectedAlbumKey(null);
                        setSearchQuery('');
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left text-xs font-medium"
                    >
                      <ListMusic className="h-4 w-4 shrink-0 text-sky-400" />
                      <span
                        className={`truncate ${
                          pendingPlaylistDeleteIds.has(getPlaylistDeleteKey(pl))
                            ? 'line-through'
                            : ''
                        }`}
                      >
                        {displayName}
                      </span>
                      <span className="ml-auto text-[10px] text-slate-500">
                        {pl.trackIds.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={
                        pendingPlaylistDeleteIds.has(getPlaylistDeleteKey(pl))
                          ? `Cancelar remoção da playlist ${displayName}`
                          : `Marcar remoção da playlist ${displayName}`
                      }
                      title={
                        pendingPlaylistDeleteIds.has(getPlaylistDeleteKey(pl))
                          ? 'Cancelar remoção da playlist e das músicas'
                          : 'Remover playlist e suas músicas na próxima sincronização'
                      }
                      onClick={() => handleQueuePlaylistDelete(pl)}
                      className={`mr-1.5 rounded-lg p-1.5 transition-colors ${
                        pendingPlaylistDeleteIds.has(getPlaylistDeleteKey(pl))
                          ? 'text-rose-300 hover:bg-rose-500/15'
                          : 'text-slate-500 hover:bg-rose-500/10 hover:text-rose-300'
                      }`}
                    >
                      {pendingPlaylistDeleteIds.has(getPlaylistDeleteKey(pl)) ? (
                        <X className="h-3.5 w-3.5" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                );
              })}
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
          {justConnected && (
            <div className="connection-celebration" role="status" aria-live="polite">
              <div className="connection-celebration-backdrop" />
              <div className="connection-celebration-card">
                <div className="connection-device-scene" aria-hidden="true">
                  <div className="connection-orbit connection-orbit-outer" />
                  <div className="connection-orbit connection-orbit-inner" />
                  <Ipod3D colorId={ipodColor} connected size="sm" />
                  <span className="connection-check-badge">
                    <CheckCircle2 className="h-7 w-7" />
                  </span>
                </div>
                <div className="connection-celebration-copy">
                  <span className="connection-celebration-kicker">
                    <span />
                    Conexão confirmada
                  </span>
                  <h2>iPod conectado!</h2>
                  <p>Sua biblioteca está pronta para sincronizar.</p>
                  {database && (
                    <div className="connection-device-details">
                      <HardDrive className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {database.deviceName} · {database.driveLetter.replace('\\', '')}
                      </span>
                    </div>
                  )}
                </div>
                <div className="connection-celebration-progress" />
              </div>
            </div>
          )}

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
                type="button"
                aria-label={
                  hasDuplicateAttention
                    ? `Revisar ${duplicateGroups.length} grupo(s) de músicas duplicadas`
                    : 'Nenhuma duplicata pendente'
                }
                title={
                  hasDuplicateAttention
                    ? `${duplicateGroups.length} grupo(s) de duplicatas pendentes`
                    : 'Nenhuma duplicata pendente'
                }
                onClick={() => setIsDuplicateReviewOpen(true)}
                disabled={!connected || !hasDuplicateAttention}
                className={`relative rounded-xl border p-2 transition-colors disabled:cursor-default ${
                  hasDuplicateAttention
                    ? 'border-amber-400/30 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20'
                    : 'border-white/10 bg-white/5 text-slate-500 opacity-60'
                }`}
              >
                <Bell
                  className={`h-4 w-4 ${hasDuplicateAttention ? 'animate-pulse' : ''}`}
                />
                {hasDuplicateAttention && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-bold text-slate-950">
                    {duplicateGroups.length > 9 ? '9+' : duplicateGroups.length}
                  </span>
                )}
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
            {connected && activeView === 'playlist' && selectedPlaylist && (
              <div className="mb-5 flex min-h-12 items-center justify-between gap-4">
                <div className="min-w-0">
                  {isEditingPlaylistName ? (
                    <div className="flex items-center gap-2">
                      <input
                        autoFocus
                        maxLength={100}
                        value={playlistNameDraft}
                        onChange={(event) => setPlaylistNameDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            handleSavePlaylistRename();
                          } else if (event.key === 'Escape') {
                            setIsEditingPlaylistName(false);
                            setPlaylistNameDraft(selectedPlaylistDisplayName);
                          }
                        }}
                        aria-label="Nome da playlist"
                        className="w-full max-w-md rounded-lg border border-emerald-400/40 bg-white/5 px-3 py-2 text-lg font-semibold text-white outline-none focus:border-emerald-300"
                      />
                      <button
                        type="button"
                        onClick={handleSavePlaylistRename}
                        aria-label="Salvar nome da playlist"
                        className="rounded-lg p-2 text-emerald-300 transition hover:bg-emerald-400/10"
                      >
                        <CheckCircle2 className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingPlaylistName(false);
                          setPlaylistNameDraft(selectedPlaylistDisplayName);
                        }}
                        aria-label="Cancelar edição do nome"
                        className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStartPlaylistRename}
                      disabled={isSyncing}
                      title="Clique para renomear a playlist"
                      className="group flex max-w-full items-center gap-2 rounded-lg text-left disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <h2 className="truncate text-xl font-semibold text-white">
                        {selectedPlaylistDisplayName}
                      </h2>
                      <Pencil className="h-4 w-4 shrink-0 text-slate-500 transition group-hover:text-emerald-300" />
                    </button>
                  )}
                  <p className="mt-1 text-xs text-slate-500">
                    {selectedPlaylistRename
                      ? `Nome atual: ${selectedPlaylist.name} · alteração pendente`
                      : `${selectedPlaylist.trackIds.length} faixa(s) · clique no nome para editar`}
                  </p>
                </div>
              </div>
            )}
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
            ) : activeView === 'albums' && !selectedAlbumKey ? (
              <div className="h-full min-h-[420px] flex flex-col items-center justify-center">
                {albums.length > 0 ? (
                  <>
                    <div
                      className={`album-carousel-stage ${isDraggingCarousel ? 'is-dragging' : ''}`}
                      role="region"
                      aria-label="Carrossel de álbuns"
                      onPointerDown={(event) => {
                        if (event.pointerType !== 'mouse' || event.button !== 0) return;
                        const clickedCard =
                          event.target instanceof Element
                            ? event.target.closest('button')
                            : null;
                        const captureTarget = clickedCard ?? event.currentTarget;
                        albumDragRef.current = {
                          startX: event.clientX,
                          lastSteps: 0,
                          moved: false,
                          captureTarget,
                        };
                        captureTarget.setPointerCapture(event.pointerId);
                        setIsDraggingCarousel(true);
                      }}
                      onPointerMove={(event) => {
                        const drag = albumDragRef.current;
                        if (!drag) return;
                        const delta = drag.startX - event.clientX;
                        if (Math.abs(delta) > 8) drag.moved = true;
                        const steps = Math.trunc(delta / 100);
                        if (steps !== drag.lastSteps) {
                          moveAlbumCarousel(steps - drag.lastSteps);
                          drag.lastSteps = steps;
                        }
                      }}
                      onPointerUp={(event) => {
                        const drag = albumDragRef.current;
                        albumDragRef.current = null;
                        setIsDraggingCarousel(false);
                        if (drag?.moved) {
                          suppressAlbumClickRef.current = true;
                          window.setTimeout(() => {
                            suppressAlbumClickRef.current = false;
                          }, 0);
                        }
                        if (drag?.captureTarget.hasPointerCapture(event.pointerId)) {
                          drag.captureTarget.releasePointerCapture(event.pointerId);
                        }
                      }}
                      onPointerCancel={() => {
                        albumDragRef.current = null;
                        setIsDraggingCarousel(false);
                      }}
                      onClickCapture={(event) => {
                        if (!suppressAlbumClickRef.current) return;
                        event.preventDefault();
                        event.stopPropagation();
                        suppressAlbumClickRef.current = false;
                      }}
                      onTouchStart={(event) => {
                        albumSwipeStartX.current = event.touches[0]?.clientX ?? null;
                      }}
                      onTouchEnd={(event) => {
                        const startX = albumSwipeStartX.current;
                        const endX = event.changedTouches[0]?.clientX;
                        albumSwipeStartX.current = null;
                        if (startX === null || endX === undefined) return;
                        const delta = endX - startX;
                        if (Math.abs(delta) > 40) moveAlbumCarousel(delta < 0 ? 1 : -1);
                      }}
                    >
                      {albums.map((alb, index) => {
                        let offset = index - albumCarouselIndex;
                        const half = albums.length / 2;
                        if (offset > half) offset -= albums.length;
                        if (offset < -half) offset += albums.length;
                        const distance = Math.abs(offset);
                        const isActive = offset === 0;
                        const scale = Math.max(0.68, 1 - distance * 0.12);

                        return (
                          <button
                            key={alb.key}
                            type="button"
                            aria-label={`${alb.name}, ${alb.artist}${isActive ? ', álbum selecionado' : ''}`}
                            aria-current={isActive ? 'true' : undefined}
                            onClick={() => {
                              if (!isActive) {
                                setAlbumCarouselIndex(index);
                                return;
                              }
                              setSelectedAlbumKey(alb.key);
                              setSearchQuery('');
                            }}
                            className={`album-carousel-card ${isActive ? 'is-active' : ''}`}
                            style={{
                              transform: `translateX(calc(-50% + ${offset * 148}px)) translateZ(${-distance * 90}px) rotateY(${offset * -28}deg) scale(${scale})`,
                              zIndex: 20 - distance,
                              opacity: distance > 2 ? 0 : 1,
                              pointerEvents: distance > 2 ? 'none' : 'auto',
                            }}
                          >
                            <div className="album-carousel-art">
                              {alb.artwork ? (
                                <img src={alb.artwork} alt="" draggable={false} />
                              ) : (
                                <Disc3 className="h-16 w-16 text-slate-500" />
                              )}
                            </div>
                            <div className="album-carousel-caption">
                              <p className="truncate text-sm font-semibold text-white">{alb.name}</p>
                              <p className="mt-1 truncate text-xs text-slate-400">{alb.artist}</p>
                              <p className="mt-2 text-[10px] uppercase tracking-wider text-slate-500">
                                {alb.tracks.length} faixa(s)
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-3 flex items-center gap-6">
                      <button
                        type="button"
                        aria-label="Álbum anterior"
                        onClick={() => moveAlbumCarousel(-1)}
                        disabled={albums.length < 2}
                        className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <span className="min-w-16 text-center text-xs tabular-nums text-slate-400">
                        {albumCarouselIndex + 1} / {albums.length}
                      </span>
                      <button
                        type="button"
                        aria-label="Próximo álbum"
                        onClick={() => moveAlbumCarousel(1)}
                        disabled={albums.length < 2}
                        className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                    </div>
                    <p className="mt-4 text-[11px] text-slate-500">
                      Clique na capa central para ver as faixas
                    </p>
                  </>
                ) : (
                  <div className="text-center text-slate-500">
                    <Disc3 className="mx-auto mb-3 h-10 w-10 opacity-40" />
                    <p className="text-sm text-slate-300">Nenhum álbum encontrado</p>
                  </div>
                )}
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
              <>
                {activeView === 'albums' && selectedAlbumKey && (
                  <div className="flex items-center gap-3 mb-4">
                    <button
                      type="button"
                      onClick={() => setSelectedAlbumKey(null)}
                      className="px-3 py-1.5 rounded-lg text-xs text-slate-300 bg-white/5 hover:bg-white/10 transition-colors"
                    >
                      Voltar aos álbuns
                    </button>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-white truncate">
                        {albums.find((album) => album.key === selectedAlbumKey)?.name}
                      </h2>
                      <p className="text-xs text-slate-400 truncate">
                        {albums.find((album) => album.key === selectedAlbumKey)?.artist}
                      </p>
                    </div>
                  </div>
                )}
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
              </>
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

      {isAlbumRecommendationsOpen && database && (
        <AlbumRecommendationsModal
          libraryAlbums={ownedAlbumsForRecommendations}
          ownedAlbums={ownedAlbumsForRecommendations}
          onClose={() => setIsAlbumRecommendationsOpen(false)}
        />
      )}

      {isDuplicateReviewOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="duplicate-review-title"
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#12141b] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
              <div>
                <h2 id="duplicate-review-title" className="text-lg font-semibold text-white">
                  Revisar músicas duplicadas
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Agrupadas pelo mesmo título e artista. Escolha manualmente o que marcar para
                  remoção.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar revisão de duplicatas"
                onClick={() => setIsDuplicateReviewOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {duplicateGroups.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  Nenhuma duplicata encontrada na biblioteca.
                </div>
              ) : (
                duplicateGroups.map((group) => (
                  <section
                    key={group.key}
                    className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.02]"
                  >
                    <div className="border-b border-white/5 px-4 py-3">
                      <p className="truncate text-sm font-semibold text-white">{group.title}</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {group.artist} · {group.tracks.length} cópias
                      </p>
                    </div>
                    <div className="divide-y divide-white/5">
                      {group.tracks.map((track, index) => {
                        const markedForDelete = pendingDeleteIds.has(track.id);
                        return (
                          <div
                            key={track.id}
                            className="flex items-center gap-3 px-4 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-slate-200">
                                Cópia {index + 1} · {track.fileType}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                {track.album || 'Álbum desconhecido'} ·{' '}
                                {formatBytes(track.fileSize)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleQueueDelete(track)}
                              className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-[10px] font-medium transition-colors ${
                                markedForDelete
                                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                              }`}
                            >
                              {markedForDelete ? 'Cancelar remoção' : 'Marcar remoção'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-6 py-4">
              <p className="max-w-sm text-[11px] text-slate-500">
                Nada será apagado até você confirmar a sincronização.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsDuplicateReviewOpen(false)}
                  className="rounded-xl px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  disabled={!duplicateGroups.some((group) =>
                    group.tracks.some((track) => pendingDeleteIds.has(track.id))
                  )}
                  onClick={() => {
                    setIsDuplicateReviewOpen(false);
                    setIsReviewOpen(true);
                  }}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Revisar fila de sincronização
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Review Before Sync Modal */}
      {isAlbumArtworkEditorOpen && selectedAlbum && (
        <AlbumArtworkEditorModal
          album={selectedAlbum.name}
          artist={selectedAlbum.artist}
          currentArtwork={selectedAlbum.artwork}
          onClose={() => setIsAlbumArtworkEditorOpen(false)}
          onSave={async (source) => {
            const result = await window.shuffleApi.saveAlbumArtwork(
              selectedAlbum.name,
              selectedAlbum.artist,
              source
            );
            if (!result.success) {
              throw new Error(result.error || 'Não foi possível salvar a capa.');
            }
            setCustomArtworkCache((previous) => ({
              ...previous,
              [selectedAlbum.key]: source,
            }));
            setIsAlbumArtworkEditorOpen(false);
            showToast('success', `Capa de "${selectedAlbum.name}" salva.`);
          }}
        />
      )}
      <ReviewSyncModal
        isOpen={isReviewOpen}
        pendingChanges={pendingChanges}
        isSyncing={isSyncing}
        syncProgress={syncProgress}
        syncError={syncError}
        onToggleItem={(id) =>
          {
            setSyncError(null);
            setPendingChanges((prev) =>
              prev.map((c) => (c.id === id ? { ...c, checked: !c.checked } : c))
            );
          }
        }
        onToggleAll={(checked) => {
          setSyncError(null);
          setPendingChanges((prev) => prev.map((c) => ({ ...c, checked })));
        }}
        onRemoveItem={(id) => {
          setSyncError(null);
          setPendingChanges((prev) => prev.filter((c) => c.id !== id));
        }}
        onConfirmSync={handleConfirmSync}
        onClose={() => {
          setSyncError(null);
          setIsReviewOpen(false);
        }}
      />
    </div>
  );
}

export default App;
