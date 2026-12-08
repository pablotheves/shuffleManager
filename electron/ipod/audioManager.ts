import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as mm from 'music-metadata';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegStatic from 'ffmpeg-static';
import {
  IpodPlaylist,
  IpodTrack,
  PendingAddItem,
  PendingSyncChange,
  SyncProgress,
} from './types';
import { writeITunesDB } from './itunesDB';
import { writeITunesSD } from './itunesSD';

// Ensure ffmpeg binary works both in dev and in packaged asar.unpacked
if (ffmpegStatic) {
  const unpackedPath = ffmpegStatic.replace('app.asar', 'app.asar.unpacked');
  ffmpeg.setFfmpegPath(fs.existsSync(unpackedPath) ? unpackedPath : ffmpegStatic);
}

const NATIVE_EXTS = new Set(['.mp3', '.m4a', '.aac', '.wav', '.aiff', '.aif']);
const TRANSCODE_EXTS = new Set(['.flac', '.ogg', '.opus', '.wma', '.webm', '.mp4', '.m4b']);

function getPlaylistDeleteKey(
  playlist: Pick<IpodPlaylist, 'id' | 'name' | 'trackIds'>
): string {
  return JSON.stringify([
    playlist.id,
    playlist.name,
    Array.from(new Set(playlist.trackIds)).sort((a, b) => a - b),
  ]);
}

export interface InspectResult {
  items: PendingAddItem[];
  rejectedFiles: string[];
}

function collectFilesFromPath(
  inputPath: string,
  playlistName?: string
): Array<{ filePath: string; playlistName?: string }> {
  const results: Array<{ filePath: string; playlistName?: string }> = [];
  let stat: fs.Stats;
  try {
    stat = fs.statSync(inputPath);
  } catch {
    return results;
  }

  if (stat.isDirectory()) {
    const dirName = path.basename(inputPath);
    const entries = fs.readdirSync(inputPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(inputPath, entry.name);
      if (entry.isDirectory()) {
        results.push(...collectFilesFromPath(full, entry.name));
      } else if (entry.isFile()) {
        results.push({ filePath: full, playlistName: playlistName || dirName });
      }
    }
  } else if (stat.isFile()) {
    results.push({ filePath: inputPath, playlistName });
  }
  return results;
}

export async function extractArtworkDataUrl(filePath: string): Promise<string | undefined> {
  try {
    if (!fs.existsSync(filePath)) return undefined;
    const metadata = await mm.parseFile(filePath, { duration: false });
    const pic = metadata.common.picture?.[0];
    if (!pic) return undefined;
    const base64 = Buffer.from(pic.data).toString('base64');
    return `data:${pic.format};base64,${base64}`;
  } catch {
    return undefined;
  }
}

export async function inspectInputPaths(paths: string[]): Promise<InspectResult> {
  const items: PendingAddItem[] = [];
  const rejectedFiles: string[] = [];

  const collected: Array<{ filePath: string; playlistName?: string }> = [];
  for (const p of paths) {
    collected.push(...collectFilesFromPath(p));
  }

  for (const { filePath, playlistName } of collected) {
    const ext = path.extname(filePath).toLowerCase();
    const isNative = NATIVE_EXTS.has(ext);
    const isTranscode = TRANSCODE_EXTS.has(ext);

    if (!isNative && !isTranscode) {
      rejectedFiles.push(path.basename(filePath));
      continue;
    }

    try {
      const stat = fs.statSync(filePath);
      const metadata = await mm.parseFile(filePath, { duration: true });
      const common = metadata.common;
      const format = metadata.format;
      const pic = common.picture?.[0];
      const artworkDataUrl = pic
        ? `data:${pic.format};base64,${Buffer.from(pic.data).toString('base64')}`
        : undefined;

      const baseTitle = path.basename(filePath, ext);

      items.push({
        id: `add-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        type: 'add',
        checked: true,
        sourcePath: filePath,
        fileName: path.basename(filePath),
        title: common.title || baseTitle,
        artist: common.artist || 'Unknown Artist',
        album: common.album || 'Unknown Album',
        genre: common.genres?.[0] || (common as any).genre?.[0] || '',
        durationMs: Math.round((format.duration || 0) * 1000),
        fileSize: stat.size,
        bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : 192,
        sampleRate: format.sampleRate || 44100,
        trackNumber: (common as any).track?.no || 0,
        year: common.year || 0,
        needsTranscode: isTranscode,
        sourceExt: ext,
        targetPlaylistName: playlistName,
        artworkDataUrl,
      });
    } catch {
      rejectedFiles.push(path.basename(filePath));
    }
  }

  return { items, rejectedFiles };
}

function transcodeToM4a(sourcePath: string, destPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    ffmpeg(sourcePath)
      .noVideo()
      .audioCodec('aac')
      .audioBitrate('256k')
      .audioFrequency(44100)
      .audioChannels(2)
      .format('ipod')
      .output(destPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

function generateIpodFilename(driveRoot: string, ext: string): { ipodPath: string; fullPath: string } {
  const musicDir = path.join(driveRoot, 'iPod_Control', 'Music');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  for (let attempt = 0; attempt < 200; attempt++) {
    const folderNum = Math.floor(Math.random() * 50);
    const folderName = `F${folderNum.toString().padStart(2, '0')}`;
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    const fileName = `${code}${ext}`;
    const fullPath = path.join(musicDir, folderName, fileName);
    if (!fs.existsSync(fullPath)) {
      fs.mkdirSync(path.join(musicDir, folderName), { recursive: true });
      return {
        ipodPath: `/iPod_Control/Music/${folderName}/${fileName}`,
        fullPath,
      };
    }
  }
  throw new Error('Could not allocate unique iPod filename');
}

function mapExtToFileType(ext: string): 'MP3' | 'M4A' | 'WAV' | 'AIFF' {
  const lower = ext.toLowerCase();
  if (lower === '.m4a' || lower === '.aac') return 'M4A';
  if (lower === '.wav') return 'WAV';
  if (lower === '.aiff' || lower === '.aif') return 'AIFF';
  return 'MP3';
}

export async function executeSync(
  driveRoot: string,
  currentTracks: IpodTrack[],
  currentPlaylists: IpodPlaylist[],
  pendingChanges: PendingSyncChange[],
  onProgress: (p: SyncProgress) => void
): Promise<{ tracks: IpodTrack[]; playlists: IpodPlaylist[] }> {
  const activeChanges = pendingChanges.filter((c) => c.checked);
  let step = 0;

  let nextTracks = [...currentTracks];
  let nextPlaylists = currentPlaylists.map((p) => ({
    ...p,
    trackIds: [...p.trackIds],
  }));

  // Ensure master playlist exists
  if (!nextPlaylists.some((p) => p.isMaster)) {
    nextPlaylists.unshift({
      id: '1000000001',
      name: 'iPod Shuffle',
      isMaster: true,
      trackIds: nextTracks.map((t) => t.id),
    });
  }

  let maxTrackId = nextTracks.reduce((max, t) => Math.max(max, t.id), 1000);

  const deletes = activeChanges.filter((c) => c.type === 'delete');
  const queuedPlaylistDeletes = activeChanges.filter((c) => c.type === 'playlist_delete');
  const queuedPlaylistRenames = activeChanges.filter((c) => c.type === 'playlist_rename');
  const playlistDeletes = queuedPlaylistDeletes.map((change) => {
    const userPlaylists = currentPlaylists.filter((playlist) => !playlist.isMaster);
    const queuedTrackIds = Array.from(new Set(change.trackIds)).sort((a, b) => a - b);
    const hasSameTracks = (playlist: IpodPlaylist) => {
      const currentTrackIds = Array.from(new Set(playlist.trackIds)).sort((a, b) => a - b);
      return (
        queuedTrackIds.length === currentTrackIds.length &&
        queuedTrackIds.every((trackId, index) => trackId === currentTrackIds[index])
      );
    };
    const playlist =
      userPlaylists.find(
        (candidate) =>
          candidate.id === change.playlistId &&
          candidate.name === change.name &&
          hasSameTracks(candidate)
      ) ||
      userPlaylists.find(
        (candidate) => candidate.name === change.name && hasSameTracks(candidate)
      ) ||
      userPlaylists.find(
        (candidate) => candidate.id === change.playlistId && candidate.name === change.name
      ) ||
      userPlaylists.find((candidate) => candidate.name === change.name);
    if (!playlist) {
      throw new Error(
        `A playlist "${change.name}" não existe mais no iPod. Atualize a biblioteca.`
      );
    }
    if (!hasSameTracks(playlist)) {
      throw new Error(
        `O conteúdo da playlist "${playlist.name}" mudou. Cancele a remoção e revise novamente.`
      );
    }
    return {
      ...change,
      playlistId: playlist.id,
      name: playlist.name,
      trackIds: [...playlist.trackIds],
    };
  });
  const playlistRenames = queuedPlaylistRenames.map((change) => {
    const userPlaylists = currentPlaylists.filter((playlist) => !playlist.isMaster);
    const queuedTrackIds = Array.from(new Set(change.trackIds)).sort((a, b) => a - b);
    const matches = userPlaylists.filter((playlist) => {
      const currentTrackIds = Array.from(new Set(playlist.trackIds)).sort((a, b) => a - b);
      return (
        playlist.id === change.playlistId &&
        playlist.name === change.oldName &&
        queuedTrackIds.length === currentTrackIds.length &&
        queuedTrackIds.every((trackId, index) => trackId === currentTrackIds[index])
      );
    });
    if (matches.length !== 1) {
      throw new Error(
        matches.length === 0
          ? `A playlist "${change.oldName}" não existe mais ou foi alterada. Atualize a biblioteca.`
          : `Não foi possível identificar exclusivamente a playlist "${change.oldName}".`
      );
    }

    const newName = change.newName.trim();
    if (!newName || newName.length > 100) {
      throw new Error('O nome da playlist deve ter entre 1 e 100 caracteres.');
    }
    return {
      ...change,
      playlistId: matches[0].id,
      oldName: matches[0].name,
      newName,
      trackIds: [...matches[0].trackIds],
    };
  });
  const tracksById = new Map(nextTracks.map((track) => [track.id, track]));
  const requestedTrackIds = new Set<number>(deletes.map((change) => change.trackId));
  for (const change of playlistDeletes) {
    for (const trackId of change.trackIds) requestedTrackIds.add(trackId);
  }
  const trackIdsToDelete = new Set(
    Array.from(requestedTrackIds).filter((trackId) => tracksById.has(trackId))
  );

  const playlistCreates = activeChanges.filter((c) => c.type === 'playlist_create');
  const adds = activeChanges.filter((c) => c.type === 'add');
  const conflictingRenameDelete = playlistRenames.some((rename) =>
    playlistDeletes.some(
      (playlist) =>
        getPlaylistDeleteKey({
          id: playlist.playlistId,
          name: playlist.name,
          trackIds: playlist.trackIds,
        }) ===
        getPlaylistDeleteKey({
          id: rename.playlistId,
          name: rename.oldName,
          trackIds: rename.trackIds,
        })
    )
  );
  const conflictingRename = playlistRenames.find((rename) => {
    const renameKey = getPlaylistDeleteKey({
      id: rename.playlistId,
      name: rename.oldName,
      trackIds: rename.trackIds,
    });
    return currentPlaylists.some(
      (playlist) =>
        !playlist.isMaster &&
        getPlaylistDeleteKey(playlist) !== renameKey &&
        playlist.name.toLowerCase() === rename.newName.toLowerCase()
    );
  });
  const duplicateRenameName = playlistRenames.find((rename, index) =>
    playlistRenames.some(
      (other, otherIndex) =>
        index !== otherIndex && other.newName.toLowerCase() === rename.newName.toLowerCase()
    )
  );
  const renameCreateConflict = playlistCreates.find((playlist) =>
    playlistRenames.some((rename) => rename.newName.toLowerCase() === playlist.name.toLowerCase())
  );
  const deletedPlaylistNames = new Set(
    playlistDeletes.map((playlist) => playlist.name.toLowerCase())
  );
  const conflictingAdd = adds.find(
    (add) =>
      add.targetPlaylistName && deletedPlaylistNames.has(add.targetPlaylistName.toLowerCase())
  );
  const conflictingCreate = playlistCreates.find((playlist) =>
    deletedPlaylistNames.has(playlist.name.toLowerCase())
  );
  if (conflictingRenameDelete) {
    throw new Error('Não é possível renomear e remover a mesma playlist na mesma sincronização.');
  }
  if (conflictingRename || duplicateRenameName) {
    throw new Error('Já existe outra playlist com esse nome.');
  }
  if (conflictingAdd || conflictingCreate || renameCreateConflict) {
    throw new Error(
      'Há alterações de playlist conflitantes na fila. Revise os nomes e as playlists selecionadas.'
    );
  }
  const totalSteps =
    trackIdsToDelete.size +
    playlistDeletes.length +
    playlistRenames.length +
    playlistCreates.length +
    adds.length +
    1;

  // 1. Delete selected tracks, including tracks contained in playlists being removed.
  const deletedIds = new Set<number>();

  for (const trackId of trackIdsToDelete) {
    const track = tracksById.get(trackId);
    if (!track) continue;
    step++;
    onProgress({
      stage: 'deleting',
      current: step,
      total: totalSteps,
      message: `Removendo ${track.title}...`,
    });

    try {
      fs.unlinkSync(track.fullPath);
    } catch (error) {
      if (
        typeof error !== 'object' ||
        error === null ||
        !('code' in error) ||
        error.code !== 'ENOENT'
      ) {
        throw error;
      }
    }
    deletedIds.add(track.id);
  }

  if (deletedIds.size > 0) {
    nextTracks = nextTracks.filter((t) => !deletedIds.has(t.id));
  }

  // 2. Remove selected playlists before updating remaining playlist track lists.
  const deletedPlaylistKeys = new Set(
    playlistDeletes.map((change) =>
      getPlaylistDeleteKey({
        id: change.playlistId,
        name: change.name,
        trackIds: change.trackIds,
      })
    )
  );
  for (const playlist of playlistDeletes) {
    step++;
    onProgress({
      stage: 'deleting',
      current: step,
      total: totalSteps,
      message: `Removendo playlist ${playlist.name}...`,
    });
  }
  nextPlaylists = nextPlaylists.filter(
    (playlist) => playlist.isMaster || !deletedPlaylistKeys.has(getPlaylistDeleteKey(playlist))
  );
  nextPlaylists = nextPlaylists.map((playlist) => {
    if (playlist.isMaster) return playlist;
    const rename = playlistRenames.find(
      (change) =>
        getPlaylistDeleteKey(playlist) ===
        getPlaylistDeleteKey({
          id: change.playlistId,
          name: change.oldName,
          trackIds: change.trackIds,
        })
    );
    if (!rename) return playlist;
    step++;
    onProgress({
      stage: 'preparing',
      current: step,
      total: totalSteps,
      message: `Renomeando playlist para ${rename.newName}...`,
    });
    return { ...playlist, name: rename.newName };
  });
  if (deletedIds.size > 0) {
    nextPlaylists = nextPlaylists.map((playlist) => ({
      ...playlist,
      trackIds: playlist.trackIds.filter((id) => !deletedIds.has(id)),
    }));
  }

  // 3. Handle Playlist Creations
  for (const pc of playlistCreates) {
    step++;
    onProgress({
      stage: 'preparing',
      current: step,
      total: totalSteps,
      message: `Criando playlist ${pc.name}...`,
    });
    if (!nextPlaylists.some((p) => !p.isMaster && p.name.toLowerCase() === pc.name.toLowerCase())) {
      nextPlaylists.push({
        id: String(Date.now() + Math.floor(Math.random() * 10000)),
        name: pc.name,
        isMaster: false,
        trackIds: [],
      });
    }
  }

  // 4. Handle Additions (with optional Transcoding)
  const tempFiles: string[] = [];

  try {
    for (const add of adds) {
      step++;
      let sourceToCopy = add.sourcePath;
      let targetExt = add.sourceExt.toLowerCase();
      if (targetExt === '.aac') targetExt = '.m4a';

      if (add.needsTranscode) {
        onProgress({
          stage: 'transcoding',
          current: step,
          total: totalSteps,
          message: `Convertendo ${add.fileName} para AAC (.m4a)...`,
        });
        targetExt = '.m4a';
        const tempOut = path.join(
          os.tmpdir(),
          `shuffle-mgr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.m4a`
        );
        await transcodeToM4a(add.sourcePath, tempOut);
        tempFiles.push(tempOut);
        sourceToCopy = tempOut;
      }

      onProgress({
        stage: 'copying',
        current: step,
        total: totalSteps,
        message: `Copiando ${add.title} para o iPod...`,
      });

      const { ipodPath, fullPath } = generateIpodFilename(driveRoot, targetExt);
      fs.copyFileSync(sourceToCopy, fullPath);
      const copiedStat = fs.statSync(fullPath);

      maxTrackId += 1;
      const newTrack: IpodTrack = {
        id: maxTrackId,
        title: add.title,
        artist: add.artist,
        album: add.album,
        genre: add.genre,
        durationMs: add.durationMs,
        fileSize: copiedStat.size,
        bitrate: add.needsTranscode ? 256 : add.bitrate,
        sampleRate: add.needsTranscode ? 44100 : add.sampleRate,
        trackNumber: add.trackNumber,
        year: add.year,
        playCount: 0,
        rating: 0,
        lastPlayed: 0,
        dateAdded: Date.now(),
        ipodPath,
        fullPath,
        fileType: mapExtToFileType(targetExt),
        artworkDataUrl: add.artworkDataUrl,
      };

      nextTracks.push(newTrack);

      // Add to Master playlist
      const master = nextPlaylists.find((p) => p.isMaster);
      if (master) master.trackIds.push(newTrack.id);

      // Add to folder-derived playlist if specified
      if (add.targetPlaylistName) {
        let pl = nextPlaylists.find(
          (p) => !p.isMaster && p.name.toLowerCase() === add.targetPlaylistName!.toLowerCase()
        );
        if (!pl) {
          pl = {
            id: String(Date.now() + Math.floor(Math.random() * 10000)),
            name: add.targetPlaylistName,
            isMaster: false,
            trackIds: [],
          };
          nextPlaylists.push(pl);
        }
        pl.trackIds.push(newTrack.id);
      }
    }

    // 4. Write iTunesDB & iTunesSD
    onProgress({
      stage: 'database',
      current: totalSteps,
      total: totalSteps,
      message: 'Atualizando iTunesDB e iTunesSD...',
    });

    writeITunesDB(driveRoot, nextTracks, nextPlaylists);
    writeITunesSD(driveRoot, nextTracks, nextPlaylists);

    // Clear Play Counts file after merging & writing DB so counts don't double on reconnect
    const playCountsPath = path.join(driveRoot, 'iPod_Control', 'iTunes', 'Play Counts');
    if (fs.existsSync(playCountsPath)) {
      try {
        fs.unlinkSync(playCountsPath);
      } catch {
        // Ignore
      }
    }

    onProgress({
      stage: 'done',
      current: totalSteps,
      total: totalSteps,
      message: 'Sincronização concluída com segurança!',
    });

    return { tracks: nextTracks, playlists: nextPlaylists };
  } finally {
    for (const tf of tempFiles) {
      try {
        if (fs.existsSync(tf)) fs.unlinkSync(tf);
      } catch {
        // Ignore
      }
    }
  }
}
