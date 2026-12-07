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
