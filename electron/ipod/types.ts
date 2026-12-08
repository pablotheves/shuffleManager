export type IpodColorId =
  | 'blue'
  | 'green'
  | 'yellow'
  | 'pink'
  | 'purple'
  | 'silver'
  | 'slate';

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
  rating: number; // 0 to 100 (20 per star)
  lastPlayed: number; // unix ms
  dateAdded: number; // unix ms
  /** Relative iPod path using forward slashes, e.g. /iPod_Control/Music/F00/ABCD.mp3 */
  ipodPath: string;
  /** Full Windows path on the connected drive, e.g. D:\iPod_Control\Music\F00\ABCD.mp3 */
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
