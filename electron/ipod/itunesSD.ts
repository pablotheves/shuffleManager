import * as fs from 'fs';
import * as path from 'path';
import { IpodPlaylist, IpodTrack } from './types';

/**
 * Generates iPod Shuffle 3G/4G iTunesSD binary database (bdhs / hths / rths / hphs / lphs).
 * This is the binary file the iPod Shuffle 4th Gen hardware actually reads to play tracks & playlists.
 */
export function writeITunesSD(
  driveRoot: string,
  tracks: IpodTrack[],
  playlists: IpodPlaylist[]
): void {
  const itunesDir = path.join(driveRoot, 'iPod_Control', 'iTunes');
  fs.mkdirSync(itunesDir, { recursive: true });

  const trackIndexById = new Map<number, number>();
  tracks.forEach((t, idx) => trackIndexById.set(t.id, idx));

  const masterPlaylist: IpodPlaylist = {
    id: playlists.find((p) => p.isMaster)?.id || '1000000001',
    name: 'iPod Shuffle',
    isMaster: true,
    trackIds: tracks.map((t) => t.id),
  };
  const userPlaylists = playlists.filter((p) => !p.isMaster);
  const allPlaylists = [masterPlaylist, ...userPlaylists];

  const BDHS_SIZE = 64;
  const HTHS_HEADER_SIZE = 20;
  const RTHS_SIZE = 372;
  const HPHS_HEADER_SIZE = 20;
  const LPHS_HEADER_SIZE = 44;

  const trackHeaderOffset = BDHS_SIZE;
  const hthsTableSize = HTHS_HEADER_SIZE + tracks.length * 4;
  const firstRthsOffset = trackHeaderOffset + hthsTableSize;
  const playlistHeaderOffset = firstRthsOffset + tracks.length * RTHS_SIZE;

  // Build rths records + track offsets
  const rthsBuffers: Buffer[] = [];
  const trackOffsetsBuf = Buffer.alloc(tracks.length * 4);

  tracks.forEach((track, idx) => {
    const rthsOffset = firstRthsOffset + idx * RTHS_SIZE;
    trackOffsetsBuf.writeUInt32LE(rthsOffset, idx * 4);

    const rths = Buffer.alloc(RTHS_SIZE);
    rths.write('rths', 0, 'ascii');
    rths.writeUInt32LE(RTHS_SIZE, 4);
    rths.writeUInt32LE(0, 8); // startPosMs
    rths.writeUInt32LE(Math.max(0, Math.round(track.durationMs)) >>> 0, 12); // stopPosMs
    rths.writeUInt32LE(0, 16); // volumeGain

    // fileType: 1 = MP3, 2 = AAC/M4A, 4 = WAV/AIFF
    const sdFileType =
      track.fileType === 'M4A' ? 2 : track.fileType === 'WAV' || track.fileType === 'AIFF' ? 4 : 1;
    rths.writeUInt32LE(sdFileType, 20);

    // filename: 256 bytes ASCII/UTF-8 with forward slashes e.g. /iPod_Control/Music/F00/ABCD.mp3
    const cleanPath = track.ipodPath.replace(/\\/g, '/');
    const pathBuf = Buffer.from(cleanPath, 'utf8');
    pathBuf.copy(rths, 24, 0, Math.min(pathBuf.length, 255));

    rths.writeUInt32LE(0, 280); // bookmarkTime
    rths.writeUInt8(0, 284); // skipWhenShuffling (0 = playable in shuffle)
    rths.writeUInt8(0, 285); // rememberPlaybackPosition
    rths.writeUInt8(0, 286); // partOfGaplessAlbum
    rths.writeUInt8(0, 287);

    // sample count estimate for gapless/playback
    const sampleRate = track.sampleRate || 44100;
    const estSamples = BigInt(Math.round((track.durationMs / 1000) * sampleRate));
    rths.writeUInt32LE(0, 288); // pregap
    rths.writeUInt32LE(0, 292); // postgap
    rths.writeBigUInt64LE(estSamples, 296); // numSamples
    rths.writeUInt32LE(0, 304);
    rths.writeUInt32LE(0, 308); // gaplessData
    rths.writeUInt32LE(0, 312);
    rths.writeUInt32LE(1, 316); // albumId
    rths.writeUInt16LE(Math.min(65535, track.trackNumber || 0), 320);
    rths.writeUInt16LE(1, 322); // discNumber

    rthsBuffers.push(rths);
  });

  // Build hths header
  const hthsHeader = Buffer.alloc(HTHS_HEADER_SIZE);
  hthsHeader.write('hths', 0, 'ascii');
  hthsHeader.writeUInt32LE(HTHS_HEADER_SIZE, 4);
  hthsHeader.writeUInt32LE(tracks.length, 8);

  // Build lphs records + playlist offsets
  const hphsTableSize = HPHS_HEADER_SIZE + allPlaylists.length * 4;
  let currentLphsOffset = playlistHeaderOffset + hphsTableSize;
  const playlistOffsetsBuf = Buffer.alloc(allPlaylists.length * 4);
  const lphsBuffers: Buffer[] = [];

  allPlaylists.forEach((pl, idx) => {
    playlistOffsetsBuf.writeUInt32LE(currentLphsOffset, idx * 4);

    const indices: number[] = [];
    for (const tid of pl.trackIds) {
      const tIdx = trackIndexById.get(tid);
      if (tIdx !== undefined) indices.push(tIdx);
    }

    const lphsSize = LPHS_HEADER_SIZE + indices.length * 4;
    const lphs = Buffer.alloc(lphsSize);
    lphs.write('lphs', 0, 'ascii');
    lphs.writeUInt32LE(lphsSize, 4);
    lphs.writeUInt32LE(indices.length, 8);
    lphs.writeUInt32LE(indices.length, 12);

    let dbidBig: bigint;
    try {
      dbidBig = BigInt(pl.id);
    } catch {
      dbidBig = BigInt(idx + 1);
    }
    lphs.writeBigUInt64LE(dbidBig, 16);
    lphs.writeUInt32LE(pl.isMaster ? 1 : 2, 24); // 1 = Master, 2 = Normal

    indices.forEach((tIdx, i) => {
      lphs.writeUInt32LE(tIdx, LPHS_HEADER_SIZE + i * 4);
    });

    lphsBuffers.push(lphs);
    currentLphsOffset += lphsSize;
  });

  // Build hphs header
  const hphsHeader = Buffer.alloc(HPHS_HEADER_SIZE);
  hphsHeader.write('hphs', 0, 'ascii');
  hphsHeader.writeUInt32LE(HPHS_HEADER_SIZE, 4);
  hphsHeader.writeUInt32LE(allPlaylists.length, 8);
  hphsHeader.writeUInt32LE(0xffffffff, 12);
  hphsHeader.writeUInt32LE(0xffffffff, 16);

  // Build bdhs header
  const bdhs = Buffer.alloc(BDHS_SIZE);
  bdhs.write('bdhs', 0, 'ascii');
  bdhs.writeUInt32LE(0x02000003, 4);
  bdhs.writeUInt32LE(BDHS_SIZE, 8);
  bdhs.writeUInt32LE(tracks.length, 12);
  bdhs.writeUInt32LE(allPlaylists.length, 16);
  bdhs.writeUInt32LE(0, 20);
  bdhs.writeUInt32LE(0, 24);
  bdhs.writeUInt8(0, 28); // maxVolume (0 = no limit)
  bdhs.writeUInt8(0, 32); // voiceoverEnabled
  bdhs.writeUInt32LE(tracks.length, 36);
  bdhs.writeUInt32LE(trackHeaderOffset, 40);
  bdhs.writeUInt32LE(playlistHeaderOffset, 44);

  const fullSD = Buffer.concat([
    bdhs,
    hthsHeader,
    trackOffsetsBuf,
    ...rthsBuffers,
    hphsHeader,
    playlistOffsetsBuf,
    ...lphsBuffers,
  ]);

  fs.writeFileSync(path.join(itunesDir, 'iTunesSD'), fullSD);
}
