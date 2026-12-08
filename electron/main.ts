import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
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

interface ItunesAlbumSearchResult {
  collectionName: string;
  artistName: string;
  artworkUrl100: string;
  releaseDate?: string;
}

interface DeezerArtist {
  id: number;
  name: string;
}

interface DeezerAlbum {
  id: number;
  title: string;
  link: string;
  cover_xl?: string;
  cover_big?: string;
  cover_medium?: string;
  release_date?: string;
  record_type?: string;
}

interface DeezerAlbumSuggestion {
  id: number;
  title: string;
  artist: string;
  coverUrl: string;
  url: string;
  year?: string;
  basedOn: string;
}

function isDeezerArtist(value: unknown): value is DeezerArtist {
  if (typeof value !== 'object' || value === null) return false;
  const artist = value as Record<string, unknown>;
  return Number.isInteger(artist.id) && typeof artist.name === 'string';
}

function isDeezerAlbum(value: unknown): value is DeezerAlbum {
  if (typeof value !== 'object' || value === null) return false;
  const album = value as Record<string, unknown>;
  return (
    Number.isInteger(album.id) &&
    typeof album.title === 'string' &&
    typeof album.link === 'string' &&
    (typeof album.cover_xl === 'string' ||
      typeof album.cover_big === 'string' ||
      typeof album.cover_medium === 'string') &&
    (album.release_date === undefined || typeof album.release_date === 'string') &&
    (album.record_type === undefined || typeof album.record_type === 'string')
  );
}

async function fetchDeezerData(url: URL): Promise<unknown[]> {
  const response = await net.fetch(url.toString(), {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`O Deezer respondeu com HTTP ${response.status}.`);
  }
  const payload: unknown = await response.json();
  if (typeof payload !== 'object' || payload === null) {
    throw new Error('O Deezer retornou uma resposta inválida.');
  }
  if ('error' in payload) {
    const error = payload.error;
    const message =
      typeof error === 'object' &&
      error !== null &&
      'message' in error &&
      typeof error.message === 'string'
        ? error.message
        : 'O Deezer não conseguiu processar a recomendação.';
    throw new Error(message);
  }
  if (!('data' in payload) || !Array.isArray(payload.data)) {
    throw new Error('O Deezer retornou uma lista inválida.');
  }
  return payload.data;
}

function isItunesAlbumSearchResult(value: unknown): value is ItunesAlbumSearchResult {
  if (typeof value !== 'object' || value === null) return false;
  const result = value as Record<string, unknown>;
  return (
    typeof result.collectionName === 'string' &&
    typeof result.artistName === 'string' &&
    typeof result.artworkUrl100 === 'string' &&
    (result.releaseDate === undefined || typeof result.releaseDate === 'string')
  );
}

function normalizeAlbumSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function getAlbumArtworkPath(album: string, artist: string): string {
  const key = `${normalizeAlbumSearchText(album)}\0${normalizeAlbumSearchText(artist)}`;
  const hash = createHash('sha256').update(key, 'utf8').digest('hex');
  return path.join(app.getPath('userData'), 'album-artwork', `${hash}.txt`);
}

function validateAlbumArtworkSource(source: string): string | undefined {
  if (typeof source !== 'string' || source.length > 12 * 1024 * 1024) {
    return 'A imagem deve ter menos de 8 MB.';
  }
  const dataUrlMatch =
    /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(source);
  if (dataUrlMatch) {
    const mimeType = dataUrlMatch[1];
    const imageBytes = Buffer.from(dataUrlMatch[2], 'base64');
    if (imageBytes.length === 0 || imageBytes.length > 8 * 1024 * 1024) {
      return 'A imagem deve ter menos de 8 MB.';
    }
    const isValidImage =
      (mimeType === 'jpeg' &&
        imageBytes[0] === 0xff &&
        imageBytes[1] === 0xd8 &&
        imageBytes[2] === 0xff) ||
      (mimeType === 'png' &&
        imageBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
      (mimeType === 'gif' &&
        ['GIF87a', 'GIF89a'].includes(imageBytes.toString('ascii', 0, 6))) ||
      (mimeType === 'webp' &&
        imageBytes.toString('ascii', 0, 4) === 'RIFF' &&
        imageBytes.toString('ascii', 8, 12) === 'WEBP');
    if (!isValidImage) return 'O conteúdo do arquivo não corresponde a uma imagem válida.';
    return undefined;
  }

  try {
    const imageUrl = new URL(source);
    if (imageUrl.protocol === 'https:' && imageUrl.hostname.endsWith('.mzstatic.com')) {
      return undefined;
    }
  } catch {
    return 'Formato de imagem inválido.';
  }
  return 'Use uma imagem PNG, JPG, GIF, WEBP ou uma capa sugerida pelo serviço online.';
}

function createFileBody(
  filePath: string,
  start?: number,
  end?: number
): ReadableStream<Uint8Array> {
  let source: fs.ReadStream | undefined;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      source =
        start === undefined
          ? fs.createReadStream(filePath)
          : fs.createReadStream(filePath, { start, end });
      source.on('data', (chunk: Buffer) => {
        const bytes = new Uint8Array(chunk.byteLength);
        bytes.set(chunk);
        controller.enqueue(bytes);
        if (controller.desiredSize !== null && controller.desiredSize <= 0) {
          source?.pause();
        }
      });
      source.on('end', () => controller.close());
      source.on('error', (error) => controller.error(error));
    },
    pull() {
      source?.resume();
    },
    cancel() {
      source?.destroy();
    },
  });
}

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
    let rawPath: string;
    try {
      const url = new URL(request.url);
      rawPath = decodeURIComponent(url.searchParams.get('path') || '');
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    if (!rawPath || !fs.existsSync(rawPath)) {
      return new Response('Not Found', { status: 404 });
    }

    const stats = fs.statSync(rawPath);
    if (!stats.isFile()) {
      return new Response('Not Found', { status: 404 });
    }

    const fileSize = stats.size;
    const contentTypes: Record<string, string> = {
      '.aif': 'audio/aiff',
      '.aiff': 'audio/aiff',
      '.m4a': 'audio/mp4',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
    };
    const headers = new Headers({
      'Accept-Ranges': 'bytes',
      'Content-Length': String(fileSize),
      'Content-Type': contentTypes[path.extname(rawPath).toLowerCase()] || 'application/octet-stream',
    });
    const rangeHeader = request.headers.get('range');

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
      if (!match || (!match[1] && !match[2]) || fileSize === 0) {
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${fileSize}` },
        });
      }

      let start: number;
      let end: number;
      if (!match[1]) {
        const suffixLength = Number(match[2]);
        if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${fileSize}` },
          });
        }
        start = Math.max(fileSize - suffixLength, 0);
        end = fileSize - 1;
      } else {
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : fileSize - 1;
      }

      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        start >= fileSize ||
        end < start
      ) {
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${fileSize}` },
        });
      }

      end = Math.min(end, fileSize - 1);
      headers.set('Content-Length', String(end - start + 1));
      headers.set('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      const body = request.method === 'HEAD' ? null : createFileBody(rawPath, start, end);
      return new Response(body, { status: 206, headers });
    }

    const body =
      request.method === 'HEAD' || fileSize === 0
        ? null
        : createFileBody(rawPath);
    return new Response(body, { headers });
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

ipcMain.handle(
  'ipod:getAlbumArtwork',
  (_event, album: string, artist: string): string | undefined => {
    const artworkPath = getAlbumArtworkPath(album, artist);
    if (!fs.existsSync(artworkPath)) return undefined;
    const source = fs.readFileSync(artworkPath, 'utf8');
    const validationError = validateAlbumArtworkSource(source);
    if (validationError) throw new Error(validationError);
    return source;
  }
);

ipcMain.handle(
  'ipod:saveAlbumArtwork',
  (
    _event,
    album: string,
    artist: string,
    source: string
  ): { success: boolean; error?: string } => {
    if (!album.trim() || !artist.trim()) {
      return { success: false, error: 'O álbum e o artista precisam estar identificados.' };
    }
    const validationError = validateAlbumArtworkSource(source);
    if (validationError) return { success: false, error: validationError };

    try {
      const artworkPath = getAlbumArtworkPath(album, artist);
      fs.mkdirSync(path.dirname(artworkPath), { recursive: true });
      fs.writeFileSync(artworkPath, source, 'utf8');
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Não foi possível salvar a capa.',
      };
    }
  }
);

ipcMain.handle(
  'ipod:searchAlbumArtworkSuggestions',
  async (
    _event,
    albumName: string,
    artistName: string
  ): Promise<{
    success: boolean;
    suggestions: { title: string; artist: string; artworkUrl: string; year?: string }[];
    error?: string;
  }> => {
    const album = albumName.trim();
    const artist = artistName.trim();
    if (!album || !artist || album === 'Unknown Album' || artist === 'Unknown Artist') {
      return { success: true, suggestions: [] };
    }

    try {
      const searchUrl = new URL('https://itunes.apple.com/search');
      searchUrl.searchParams.set('term', `${artist} ${album}`);
      searchUrl.searchParams.set('entity', 'album');
      searchUrl.searchParams.set('limit', '25');

      const response = await net.fetch(searchUrl.toString(), {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        return {
          success: false,
          suggestions: [],
          error: `O serviço de capas respondeu com HTTP ${response.status}.`,
        };
      }

      const payload: unknown = await response.json();
      if (
        typeof payload !== 'object' ||
        payload === null ||
        !('results' in payload) ||
        !Array.isArray(payload.results)
      ) {
        return {
          success: false,
          suggestions: [],
          error: 'Resposta inválida do serviço de capas.',
        };
      }
      const results = payload.results.filter(isItunesAlbumSearchResult);
      const seenArtworkUrls = new Set<string>();
      const suggestions = results.flatMap((result) => {
        let imageUrl: URL;
        try {
          imageUrl = new URL(result.artworkUrl100);
        } catch {
          return [];
        }
        if (
          imageUrl.protocol !== 'https:' ||
          !imageUrl.hostname.endsWith('.mzstatic.com')
        ) {
          return [];
        }
        const artworkUrl = imageUrl
          .toString()
          .replace(/\/\d+x\d+bb(?=\.)/, '/600x600bb');
        if (seenArtworkUrls.has(artworkUrl)) return [];
        seenArtworkUrls.add(artworkUrl);
        return [
          {
            title: result.collectionName,
            artist: result.artistName,
            artworkUrl,
            year: result.releaseDate?.slice(0, 4),
          },
        ];
      });

      return { success: true, suggestions: suggestions.slice(0, 12) };
    } catch (error) {
      return {
        success: false,
        suggestions: [],
        error: error instanceof Error ? error.message : 'Falha ao buscar capa online.',
      };
    }
  }
);

ipcMain.handle(
  'ipod:getAlbumRecommendations',
  async (
    _event,
    seedAlbums: { title: string; artist: string }[],
    ownedAlbums: { title: string; artist: string }[]
  ): Promise<{
    success: boolean;
    suggestions: DeezerAlbumSuggestion[];
    error?: string;
  }> => {
    if (!Array.isArray(seedAlbums) || !Array.isArray(ownedAlbums)) {
      return {
        success: false,
        suggestions: [],
        error: 'Não foi possível ler os artistas e álbuns da biblioteca.',
      };
    }

    const seeds = Array.from(
      new Map(
        seedAlbums
          .filter(
            (album): album is { title: string; artist: string } =>
              typeof album?.title === 'string' && typeof album?.artist === 'string'
          )
          .map((album) => ({
            title: album.title.trim(),
            artist: album.artist.trim(),
          }))
          .filter(
            (album) =>
              album.title.length > 0 &&
              album.title.length <= 160 &&
              album.artist.length > 0 &&
              album.artist.length <= 120
          )
          .map((album) => [
            `${normalizeAlbumSearchText(album.title)}::${normalizeAlbumSearchText(album.artist)}`,
            album,
          ] as const)
      ).values()
    ).slice(0, 2);
    if (seeds.length === 0) return { success: true, suggestions: [] };

    const ownedAlbumKeys = new Set(
      ownedAlbums.flatMap((album) =>
        typeof album?.title === 'string' && typeof album?.artist === 'string'
          ? [`${normalizeAlbumSearchText(album.title)}::${normalizeAlbumSearchText(album.artist)}`]
          : []
      )
    );

    try {
      const seedArtists = (
        await Promise.all(
          seeds.map(async (seedAlbum) => {
            const searchUrl = new URL('https://api.deezer.com/search/artist');
            searchUrl.searchParams.set('q', seedAlbum.artist);
            searchUrl.searchParams.set('limit', '5');
            const artists = (await fetchDeezerData(searchUrl)).filter(isDeezerArtist);
            const exactMatch = artists.find(
              (artist) =>
                normalizeAlbumSearchText(artist.name) ===
                normalizeAlbumSearchText(seedAlbum.artist)
            );
            return exactMatch ? { artist: exactMatch, seedAlbum } : undefined;
          })
        )
      ).filter(
        (
          entry
        ): entry is {
          artist: DeezerArtist;
          seedAlbum: { title: string; artist: string };
        } => Boolean(entry)
      );

      const seedArtistIds = new Set(seedArtists.map(({ artist }) => artist.id));
      const similarArtists = new Map<number, { artist: DeezerArtist; basedOn: string }>();
      const relatedLists = await Promise.all(
        seedArtists.map(async ({ artist, seedAlbum }) => {
          const relatedUrl = new URL(
            `https://api.deezer.com/artist/${artist.id}/related`
          );
          relatedUrl.searchParams.set('limit', '5');
          return {
            seedAlbum,
            artists: (await fetchDeezerData(relatedUrl)).filter(isDeezerArtist),
          };
        })
      );

      for (const related of relatedLists) {
        for (const artist of related.artists.slice(0, 3)) {
          if (seedArtistIds.has(artist.id) || similarArtists.has(artist.id)) continue;
          similarArtists.set(artist.id, {
            artist,
            basedOn: `${related.seedAlbum.title} · ${related.seedAlbum.artist}`,
          });
        }
      }

      const albumLists = await Promise.all(
        Array.from(similarArtists.values()).map(async ({ artist, basedOn }) => {
          const albumsUrl = new URL(`https://api.deezer.com/artist/${artist.id}/albums`);
          albumsUrl.searchParams.set('limit', '8');
          albumsUrl.searchParams.set('order', 'RATING');
          return {
            artist,
            basedOn,
            albums: (await fetchDeezerData(albumsUrl)).filter(isDeezerAlbum),
          };
        })
      );

      const seenAlbumKeys = new Set<string>();
      const suggestions = albumLists.flatMap(({ artist, basedOn, albums }) =>
        albums.flatMap((album) => {
          if (album.record_type && album.record_type !== 'album') return [];
          const albumKey = `${normalizeAlbumSearchText(album.title)}::${normalizeAlbumSearchText(artist.name)}`;
          if (ownedAlbumKeys.has(albumKey) || seenAlbumKeys.has(albumKey)) return [];

          let albumUrl: URL;
          let coverUrl: URL | undefined;
          try {
            albumUrl = new URL(album.link);
            for (const candidate of [album.cover_xl, album.cover_big, album.cover_medium]) {
              if (!candidate) continue;
              const parsedCover = new URL(candidate);
              if (
                parsedCover.protocol === 'https:' &&
                parsedCover.hostname.endsWith('.dzcdn.net')
              ) {
                coverUrl = parsedCover;
                break;
              }
            }
          } catch {
            return [];
          }
          if (
            albumUrl.protocol !== 'https:' ||
            albumUrl.hostname !== 'www.deezer.com' ||
            !/^\/album\/\d+\/?$/.test(albumUrl.pathname) ||
            !coverUrl
          ) {
            return [];
          }

          seenAlbumKeys.add(albumKey);
          return [
            {
              id: album.id,
              title: album.title,
              artist: artist.name,
              coverUrl: coverUrl.toString(),
              url: albumUrl.toString(),
              year: album.release_date?.slice(0, 4),
              basedOn,
            },
          ];
        })
      );

      return { success: true, suggestions: suggestions.slice(0, 18) };
    } catch (error) {
      return {
        success: false,
        suggestions: [],
        error: error instanceof Error ? error.message : 'Falha ao buscar sugestões no Deezer.',
      };
    }
  }
);

ipcMain.handle(
  'ipod:openDeezerAlbum',
  async (_event, url: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const albumUrl = new URL(url);
      if (
        albumUrl.protocol !== 'https:' ||
        albumUrl.hostname !== 'www.deezer.com' ||
        !/^\/album\/\d+\/?$/.test(albumUrl.pathname)
      ) {
        return { success: false, error: 'Link de álbum do Deezer inválido.' };
      }
      await shell.openExternal(albumUrl.toString());
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Não foi possível abrir o Deezer.',
      };
    }
  }
);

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
