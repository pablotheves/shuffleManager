export type IpodColorId =
  | 'blue'
  | 'green'
  | 'yellow'
  | 'pink'
  | 'purple'
  | 'silver'
  | 'slate';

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
  { id: 'blue', name: 'Blue', hex: '#14a6d8', metalness: 0.65, roughness: 0.32, wheelRingHex: '#f8fafc', iconColor: '#94a3b8' },
  { id: 'green', name: 'Green', hex: '#4ebe7a', metalness: 0.65, roughness: 0.32, wheelRingHex: '#f8fafc', iconColor: '#94a3b8' },
  { id: 'yellow', name: 'Yellow', hex: '#d8db48', metalness: 0.62, roughness: 0.32, wheelRingHex: '#f8fafc', iconColor: '#94a3b8' },
  { id: 'pink', name: 'Pink', hex: '#f16a6b', metalness: 0.65, roughness: 0.32, wheelRingHex: '#f8fafc', iconColor: '#94a3b8' },
  { id: 'purple', name: 'Purple', hex: '#c082c3', metalness: 0.65, roughness: 0.32, wheelRingHex: '#f8fafc', iconColor: '#94a3b8' },
  { id: 'silver', name: 'Silver', hex: '#cfd3d6', metalness: 0.78, roughness: 0.28, wheelRingHex: '#121417', iconColor: '#ffffff' },
  { id: 'slate', name: 'Slate', hex: '#282d38', metalness: 0.62, roughness: 0.38, wheelRingHex: '#0d0f13', iconColor: '#ffffff' },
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

export type PendingSyncChange =
  | PendingAddItem
  | PendingDeleteItem
  | PendingPlaylistCreateItem;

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
