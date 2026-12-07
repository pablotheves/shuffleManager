import { app, BrowserWindow, dialog, ipcMain, net, protocol } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { detectConnectedIpod, clearVolumeCache } from './ipod/driveDetector';
import { parseITunesDB, writeITunesDB } from './ipod/itunesDB';
import { writeITunesSD } from './ipod/itunesSD';
import { executeSync, extractArtworkDataUrl, inspectInputPaths } from './ipod/audioManager';
import { IpodDatabase, PendingSyncChange } from './ipod/types';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ipod-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let currentDatabase: IpodDatabase | null = null;
let currentDriveRoot: string | null = null;
let pollTimer: NodeJS.Timeout | null = null;

function getStatsFilePath(): string {
  return path.join(app.getPath('userData'), 'shuffle-manager-stats.json');
}

function saveStatsToComputer(db: IpodDatabase): void {
  try {
    const statsPath = getStatsFilePath();
    let existing: Record<string, { playCount: number; rating: number; lastPlayed: number }> = {};
    if (fs.existsSync(statsPath)) {
      existing = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
    }
    for (const track of db.tracks) {
      const key = `${track.artist}::${track.title}`.toLowerCase();
      const prev = existing[key];
      existing[key] = {
        playCount: Math.max(prev?.playCount || 0, track.playCount || 0),
        rating: track.rating || prev?.rating || 0,
        lastPlayed: Math.max(prev?.lastPlayed || 0, track.lastPlayed || 0),
      };
    }
    fs.writeFileSync(statsPath, JSON.stringify(existing, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

async function scanIpodState(forceReload = false): Promise<{
  connected: boolean;
  database: IpodDatabase | null;
}> {
  const detected = await detectConnectedIpod();

  if (!detected) {
    if (currentDriveRoot !== null) {
      clearVolumeCache(currentDriveRoot);
      currentDriveRoot = null;
      currentDatabase = null;
    }
    return { connected: false, database: null };
  }

  if (!forceReload && currentDriveRoot === detected.driveLetter && currentDatabase) {
    currentDatabase.freeBytes = detected.freeBytes;
    currentDatabase.totalBytes = detected.totalBytes;
    return { connected: true, database: currentDatabase };
  }

  const parsed = parseITunesDB(detected.driveLetter);
  currentDriveRoot = detected.driveLetter;
  currentDatabase = {
    driveLetter: detected.driveLetter,
    deviceName: detected.deviceName,
    totalBytes: detected.totalBytes,
    freeBytes: detected.freeBytes,
    tracks: parsed.tracks,
    playlists: parsed.playlists,
    syncedPlayCountsCount: parsed.syncedPlayCountsCount,
  };

  saveStatsToComputer(currentDatabase);
  return { connected: true, database: currentDatabase };
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'Shuffle Manager',
    backgroundColor: '#0b0c10',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0b0c10',
      symbolColor: '#cbd5e1',
      height: 38,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  protocol.handle('ipod-media', (request) => {
    try {
      const url = new URL(request.url);
      const rawPath = decodeURIComponent(url.searchParams.get('path') || '');
      if (!rawPath || !fs.existsSync(rawPath)) {
        return new Response('Not Found', { status: 404 });
      }
      return net.fetch(pathToFileURL(rawPath).toString());
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });

  createWindow();

  let lastConnectedState: boolean | null = null;
  let lastDriveLetter: string | null = null;

  pollTimer = setInterval(async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const prevDrive = lastDriveLetter;
    const status = await scanIpodState(false);
    const nextDrive = status.database?.driveLetter || null;

    if (lastConnectedState !== status.connected || prevDrive !== nextDrive) {
      lastConnectedState = status.connected;
      lastDriveLetter = nextDrive;
      mainWindow.webContents.send('ipod:statusChanged', status);
    }
  }, 2000);
});

app.on('window-all-closed', () => {
  if (pollTimer) clearInterval(pollTimer);
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handlers
ipcMain.handle('ipod:getStatus', async () => {
  return scanIpodState(false);
});

ipcMain.handle('ipod:scanNow', async () => {
  return scanIpodState(true);
});

ipcMain.handle('ipod:selectFiles', async () => {
  if (!mainWindow) return { items: [], rejectedFiles: [] };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar Músicas para o iPod Shuffle',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Arquivos de Áudio',
        extensions: ['mp3', 'm4a', 'aac', 'wav', 'aiff', 'aif', 'flac', 'ogg', 'opus', 'wma'],
      },
      { name: 'Todos os Arquivos', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return { items: [], rejectedFiles: [] };
  }
  return inspectInputPaths(result.filePaths);
});

ipcMain.handle('ipod:selectFolder', async () => {
  if (!mainWindow) return { items: [], rejectedFiles: [] };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar Pasta de Músicas (será criada uma Playlist)',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return { items: [], rejectedFiles: [] };
  }
  return inspectInputPaths(result.filePaths);
});

ipcMain.handle('ipod:inspectPaths', async (_event, paths: string[]) => {
  return inspectInputPaths(paths);
});

ipcMain.handle('ipod:getTrackArtwork', async (_event, fullPath: string) => {
  return extractArtworkDataUrl(fullPath);
});

ipcMain.handle('ipod:executeSync', async (_event, pendingChanges: PendingSyncChange[]) => {
  if (!currentDriveRoot || !currentDatabase) {
    return { success: false, error: 'Nenhum iPod Shuffle conectado.' };
  }

  try {
    const result = await executeSync(
      currentDriveRoot,
      currentDatabase.tracks,
      currentDatabase.playlists,
      pendingChanges,
      (progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ipod:syncProgress', progress);
        }
      }
    );

    const detected = await detectConnectedIpod();
    currentDatabase = {
      ...currentDatabase,
      tracks: result.tracks,
      playlists: result.playlists,
      freeBytes: detected?.freeBytes ?? currentDatabase.freeBytes,
      totalBytes: detected?.totalBytes ?? currentDatabase.totalBytes,
    };

    saveStatsToComputer(currentDatabase);
    return { success: true, database: currentDatabase };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro durante a sincronização.' };
  }
});

ipcMain.handle(
  'ipod:updateTrackMeta',
  async (_event, trackId: number, updates: { rating?: number; playCount?: number }) => {
    if (!currentDriveRoot || !currentDatabase) {
      return { success: false };
    }
    const track = currentDatabase.tracks.find((t) => t.id === trackId);
    if (!track) return { success: false };

    if (typeof updates.rating === 'number') track.rating = updates.rating;
    if (typeof updates.playCount === 'number') track.playCount = updates.playCount;

    writeITunesDB(currentDriveRoot, currentDatabase.tracks, currentDatabase.playlists);
    writeITunesSD(currentDriveRoot, currentDatabase.tracks, currentDatabase.playlists);
    saveStatsToComputer(currentDatabase);

    return { success: true, database: currentDatabase };
  }
);
