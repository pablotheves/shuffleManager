import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { IpodDatabase, PendingSyncChange, SyncProgress } from './ipod/types';

export interface InspectResponse {
  items: any[];
  rejectedFiles: string[];
}

contextBridge.exposeInMainWorld('shuffleApi', {
  getStatus: (): Promise<{ connected: boolean; database: IpodDatabase | null }> =>
    ipcRenderer.invoke('ipod:getStatus'),

  scanNow: (): Promise<{ connected: boolean; database: IpodDatabase | null }> =>
    ipcRenderer.invoke('ipod:scanNow'),

  onStatusChanged: (
    callback: (payload: { connected: boolean; database: IpodDatabase | null }) => void
  ) => {
    const listener = (_: unknown, payload: { connected: boolean; database: IpodDatabase | null }) =>
      callback(payload);
    ipcRenderer.on('ipod:statusChanged', listener);
    return () => ipcRenderer.removeListener('ipod:statusChanged', listener);
  },

  selectFiles: (): Promise<InspectResponse> => ipcRenderer.invoke('ipod:selectFiles'),

  selectFolder: (): Promise<InspectResponse> => ipcRenderer.invoke('ipod:selectFolder'),

  inspectPaths: (paths: string[]): Promise<InspectResponse> =>
    ipcRenderer.invoke('ipod:inspectPaths', paths),

  getPathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  getTrackArtwork: (fullPath: string): Promise<string | undefined> =>
    ipcRenderer.invoke('ipod:getTrackArtwork', fullPath),

  getAlbumArtwork: (album: string, artist: string): Promise<string | undefined> =>
    ipcRenderer.invoke('ipod:getAlbumArtwork', album, artist),

  saveAlbumArtwork: (
    album: string,
    artist: string,
    source: string
  ): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('ipod:saveAlbumArtwork', album, artist, source),

  searchAlbumArtworkSuggestions: (
    album: string,
    artist: string
  ): Promise<{
    success: boolean;
    suggestions: { title: string; artist: string; artworkUrl: string; year?: string }[];
    error?: string;
  }> => ipcRenderer.invoke('ipod:searchAlbumArtworkSuggestions', album, artist),

  getAlbumRecommendations: (
    seedAlbums: { title: string; artist: string }[],
    ownedAlbums: { title: string; artist: string }[]
  ): Promise<{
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
  }> => ipcRenderer.invoke('ipod:getAlbumRecommendations', seedAlbums, ownedAlbums),

  openDeezerAlbum: (url: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('ipod:openDeezerAlbum', url),

  executeSync: (
    pendingChanges: PendingSyncChange[]
  ): Promise<{ success: boolean; database?: IpodDatabase; error?: string }> =>
    ipcRenderer.invoke('ipod:executeSync', pendingChanges),

  onSyncProgress: (callback: (progress: SyncProgress) => void) => {
    const listener = (_: unknown, progress: SyncProgress) => callback(progress);
    ipcRenderer.on('ipod:syncProgress', listener);
    return () => ipcRenderer.removeListener('ipod:syncProgress', listener);
  },

  updateTrackMeta: (
    trackId: number,
    updates: { rating?: number; playCount?: number }
  ): Promise<{ success: boolean; database?: IpodDatabase }> =>
    ipcRenderer.invoke('ipod:updateTrackMeta', trackId, updates),

  createDemoIpod: (): Promise<{ connected: boolean; database: IpodDatabase | null }> =>
    ipcRenderer.invoke('ipod:createDemo'),
});
