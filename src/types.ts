export type IpodColorId =
  | 'blue'
  | 'green'
  | 'yellow'
  | 'pink'
  | 'purple'
  | 'silver'
  | 'slate'
  | 'red';

export interface IpodColorOption {
  id: IpodColorId;
  name: string;
  hex: string;
  metalness: number;
  roughness: number;
  wheelRingHex: string;
  iconColor: string;
}

export const IPOD_COLORS: IpodColorOption[] = [
  { id: 'pink', name: 'Pink', hex: '#F06292', metalness: 0.65, roughness: 0.32, wheelRingHex: '#F5F5F7', iconColor: '#9E9E9E' },
  { id: 'yellow', name: 'Yellow', hex: '#FDD835', metalness: 0.62, roughness: 0.32, wheelRingHex: '#F5F5F7', iconColor: '#9E9E9E' },
  { id: 'blue', name: 'Blue', hex: '#29B6F6', metalness: 0.65, roughness: 0.32, wheelRingHex: '#F5F5F7', iconColor: '#9E9E9E' },
  { id: 'green', name: 'Green', hex: '#8BC34A', metalness: 0.65, roughness: 0.32, wheelRingHex: '#F5F5F7', iconColor: '#9E9E9E' },
  { id: 'purple', name: 'Purple', hex: '#9575CD', metalness: 0.65, roughness: 0.32, wheelRingHex: '#F5F5F7', iconColor: '#9E9E9E' },
  { id: 'silver', name: 'Silver', hex: '#E0E0E2', metalness: 0.78, roughness: 0.28, wheelRingHex: '#1C1C1E', iconColor: '#F5F5F7' },
  { id: 'slate', name: 'Slate', hex: '#37393E', metalness: 0.62, roughness: 0.38, wheelRingHex: '#1C1C1E', iconColor: '#F5F5F7' },
  { id: 'red', name: '(PRODUCT)RED', hex: '#D32F2F', metalness: 0.65, roughness: 0.32, wheelRingHex: '#F5F5F7', iconColor: '#9E9E9E' },
];

export interface IpodTrack {
  id: number;
  title: string;
  artist: string;
  album: string;
  genre: string;
  durationMs: number;
  fileSize: number;
  bitrate: number;
  sampleRate: number;
  trackNumber: number;
  year: number;
  playCount: number;
  rating: number;
  lastPlayed: number;
  dateAdded: number;
  ipodPath: string;
  fullPath: string;
  fileType: 'MP3' | 'M4A' | 'WAV' | 'AIFF';
  artworkDataUrl?: string;
}

export interface IpodPlaylist {
  id: string;
  name: string;
  isMaster: boolean;
  trackIds: number[];
}

export interface IpodDatabase {
  driveLetter: string;
  deviceName: string;
  totalBytes: number;
  freeBytes: number;
  tracks: IpodTrack[];
  playlists: IpodPlaylist[];
  syncedPlayCountsCount: number;
}

export interface PendingAddItem {
  id: string;
  type: 'add';
  checked: boolean;
  sourcePath: string;
  fileName: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  durationMs: number;
  fileSize: number;
  bitrate: number;
  sampleRate: number;
  trackNumber: number;
  year: number;
  needsTranscode: boolean;
  sourceExt: string;
  targetPlaylistName?: string;
  artworkDataUrl?: string;
}

export interface PendingDeleteItem {
  id: string;
  type: 'delete';
  checked: boolean;
  trackId: number;
  title: string;
  artist: string;
  ipodPath: string;
  fileSize: number;
}

export interface PendingPlaylistCreateItem {
  id: string;
  type: 'playlist_create';
  checked: boolean;
  name: string;
}

export interface PendingPlaylistRenameItem {
  id: string;
  type: 'playlist_rename';
  checked: boolean;
  playlistId: string;
  oldName: string;
  newName: string;
  trackIds: number[];
}

export interface PendingPlaylistDeleteItem {
  id: string;
  type: 'playlist_delete';
  checked: boolean;
  playlistId: string;
  name: string;
  trackIds: number[];
}

export type PendingSyncChange =
  | PendingAddItem
  | PendingDeleteItem
  | PendingPlaylistCreateItem
  | PendingPlaylistRenameItem
  | PendingPlaylistDeleteItem;

export interface SyncProgress {
  stage: 'preparing' | 'transcoding' | 'copying' | 'deleting' | 'database' | 'done' | 'error';
  current: number;
  total: number;
  message: string;
}

declare global {
  interface Window {
    shuffleApi: {
      getStatus: () => Promise<{ connected: boolean; database: IpodDatabase | null }>;
      scanNow: () => Promise<{ connected: boolean; database: IpodDatabase | null }>;
      onStatusChanged: (
        cb: (payload: { connected: boolean; database: IpodDatabase | null }) => void
      ) => () => void;
      selectFiles: () => Promise<{ items: PendingAddItem[]; rejectedFiles: string[] }>;
      selectFolder: () => Promise<{ items: PendingAddItem[]; rejectedFiles: string[] }>;
      inspectPaths: (paths: string[]) => Promise<{ items: PendingAddItem[]; rejectedFiles: string[] }>;
      getPathForFile: (file: File) => string;
      getTrackArtwork: (fullPath: string) => Promise<string | undefined>;
      getAlbumArtwork: (album: string, artist: string) => Promise<string | undefined>;
      saveAlbumArtwork: (
        album: string,
        artist: string,
        source: string
      ) => Promise<{ success: boolean; error?: string }>;
      searchAlbumArtworkSuggestions: (
        album: string,
        artist: string
      ) => Promise<{
        success: boolean;
        suggestions: { title: string; artist: string; artworkUrl: string; year?: string }[];
        error?: string;
      }>;
      getAlbumRecommendations: (
        seedAlbums: { title: string; artist: string }[],
        ownedAlbums: { title: string; artist: string }[]
      ) => Promise<{
        success: boolean;
        suggestions: {
          id: number;
          title: string;
          artist: string;
          coverUrl: string;
          url: string;
          year?: string;
          basedOn: string;
        }[];
        error?: string;
      }>;
      openDeezerAlbum: (url: string) => Promise<{ success: boolean; error?: string }>;
      executeSync: (
        pendingChanges: PendingSyncChange[]
      ) => Promise<{ success: boolean; database?: IpodDatabase; error?: string }>;
      onSyncProgress: (cb: (progress: SyncProgress) => void) => () => void;
      updateTrackMeta: (
        trackId: number,
        updates: { rating?: number; playCount?: number }
      ) => Promise<{ success: boolean; database?: IpodDatabase }>;
    };
  }
}
