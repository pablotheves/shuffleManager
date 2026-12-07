import * as fs from 'fs';
import * as path from 'path';
import { IpodPlaylist, IpodTrack } from './types';

const MAC_EPOCH_OFFSET_SEC = 2082844800; // Seconds between 1904-01-01 and 1970-01-01

export function macToUnixMs(macSec: number): number {
  if (!macSec || macSec <= MAC_EPOCH_OFFSET_SEC) return 0;
  return (macSec - MAC_EPOCH_OFFSET_SEC) * 1000;
}

export function unixMsToMac(unixMs: number): number {
  if (!unixMs || unixMs <= 0) return 0;
  return Math.floor(unixMs / 1000) + MAC_EPOCH_OFFSET_SEC;
}

function readTag(buf: Buffer, offset: number): string {
  if (offset + 4 > buf.length) return '';
  return buf.toString('ascii', offset, offset + 4);
}

function ipodLocationToPaths(driveRoot: string, loc: string): { ipodPath: string; fullPath: string } {
  // iTunesDB stores location with colons, e.g. ":iPod_Control:Music:F00:ABCD.mp3"
  const normalized = loc.replace(/:/g, '/').replace(/^\/+/, '');
  const ipodPath = '/' + normalized;
  const fullPath = path.join(driveRoot, ...normalized.split('/'));
  return { ipodPath, fullPath };
}

function ipodPathToLocation(ipodPath: string): string {
  // Convert "/iPod_Control/Music/F00/ABCD.mp3" -> ":iPod_Control:Music:F00:ABCD.mp3"
  const clean = ipodPath.replace(/\\/g, '/').replace(/^\/+/, '');
  return ':' + clean.split('/').join(':');
}

function parseMhodString(buf: Buffer, offset: number): { type: number; value: string; nextOffset: number } {
  const headerSize = buf.readUInt32LE(offset + 4);
  const totalSize = buf.readUInt32LE(offset + 8);
  const type = buf.readUInt32LE(offset + 12);
  let value = '';

  if (type >= 1 && type <= 14 && offset + headerSize + 16 <= buf.length) {
    const encoding = buf.readUInt32LE(offset + headerSize); // 1 = UTF-16LE, 2 = UTF-8
    const strLen = buf.readUInt32LE(offset + headerSize + 4);
    const strStart = offset + headerSize + 16;
    if (strStart + strLen <= offset + totalSize && strStart + strLen <= buf.length) {
      if (encoding === 2) {
        value = buf.toString('utf8', strStart, strStart + strLen);
      } else {
        value = buf.toString('utf16le', strStart, strStart + strLen);
      }
    }
  }

  return { type, value: value.replace(/\0+$/, ''), nextOffset: offset + totalSize };
}

function inferFileType(extOrFourCC: string, ipodPath: string): 'MP3' | 'M4A' | 'WAV' | 'AIFF' {
  const upper = (extOrFourCC + ' ' + path.extname(ipodPath)).toUpperCase();
  if (upper.includes('M4A') || upper.includes('AAC') || upper.includes('MP4')) return 'M4A';
  if (upper.includes('WAV')) return 'WAV';
  if (upper.includes('AIF')) return 'AIFF';
  return 'MP3';
}

export interface ParsedITunesDB {
  tracks: IpodTrack[];
  playlists: IpodPlaylist[];
  syncedPlayCountsCount: number;
}

export function parseITunesDB(driveRoot: string): ParsedITunesDB {
  const dbPath = path.join(driveRoot, 'iPod_Control', 'iTunes', 'iTunesDB');
  if (!fs.existsSync(dbPath)) {
    return { tracks: [], playlists: [], syncedPlayCountsCount: 0 };
  }

  const buf = fs.readFileSync(dbPath);
  if (buf.length < 16 || readTag(buf, 0) !== 'mhbd') {
    return { tracks: [], playlists: [], syncedPlayCountsCount: 0 };
  }

  const mhbdHeaderSize = buf.readUInt32LE(4);
  const childCount = buf.readUInt32LE(20);

  const tracks: IpodTrack[] = [];
  const playlists: IpodPlaylist[] = [];

  let offset = mhbdHeaderSize;

  for (let c = 0; c < childCount && offset + 16 <= buf.length; c++) {
    if (readTag(buf, offset) !== 'mhsd') break;
    const mhsdHeaderSize = buf.readUInt32LE(offset + 4);
    const mhsdTotalSize = buf.readUInt32LE(offset + 8);
    const mhsdType = buf.readUInt32LE(offset + 12);

    const listOffset = offset + mhsdHeaderSize;

    if (mhsdType === 1 && listOffset + 12 <= buf.length && readTag(buf, listOffset) === 'mhlt') {
      const mhltHeaderSize = buf.readUInt32LE(listOffset + 4);
      const trackCount = buf.readUInt32LE(listOffset + 8);
      let tOffset = listOffset + mhltHeaderSize;

      for (let i = 0; i < trackCount && tOffset + 16 <= buf.length; i++) {
        if (readTag(buf, tOffset) !== 'mhit') break;
        const mhitHeaderSize = buf.readUInt32LE(tOffset + 4);
        const mhitTotalSize = buf.readUInt32LE(tOffset + 8);
        const mhodCount = buf.readUInt32LE(tOffset + 12);
        const trackId = buf.readUInt32LE(tOffset + 16);
        const fourCC = buf.toString('ascii', tOffset + 24, tOffset + 28);
        const rating = buf.readUInt8(tOffset + 31);
        const fileSize = buf.readUInt32LE(tOffset + 36);
        const durationMs = buf.readUInt32LE(tOffset + 40);
        const trackNumber = buf.readUInt32LE(tOffset + 44);
        const year = buf.readUInt32LE(tOffset + 52);
        const bitrate = buf.readUInt32LE(tOffset + 56);
        const sampleRateFixed = buf.readUInt32LE(tOffset + 60);
        const sampleRate = sampleRateFixed > 0xffff ? Math.round(sampleRateFixed / 0x10000) : sampleRateFixed;
        const playCount = buf.readUInt32LE(tOffset + 80);
        const lastPlayed = macToUnixMs(buf.readUInt32LE(tOffset + 88));
        const dateAdded = macToUnixMs(buf.readUInt32LE(tOffset + 104));

        let title = 'Untitled Track';
        let artist = 'Unknown Artist';
        let album = 'Unknown Album';
        let genre = '';
        let location = '';

        let mOffset = tOffset + mhitHeaderSize;
        for (let m = 0; m < mhodCount && mOffset + 16 <= tOffset + mhitTotalSize; m++) {
          if (readTag(buf, mOffset) !== 'mhod') break;
          const parsed = parseMhodString(buf, mOffset);
          if (parsed.type === 1 && parsed.value) title = parsed.value;
          else if (parsed.type === 2 && parsed.value) location = parsed.value;
          else if (parsed.type === 3 && parsed.value) album = parsed.value;
          else if (parsed.type === 4 && parsed.value) artist = parsed.value;
          else if (parsed.type === 5 && parsed.value) genre = parsed.value;
          mOffset = parsed.nextOffset;
        }

        const { ipodPath, fullPath } = ipodLocationToPaths(driveRoot, location);

        tracks.push({
          id: trackId,
          title,
          artist,
          album,
          genre,
          durationMs,
          fileSize,
          bitrate,
          sampleRate: sampleRate || 44100,
          trackNumber,
          year,
          playCount,
          rating,
          lastPlayed,
          dateAdded: dateAdded || Date.now(),
          ipodPath,
          fullPath,
          fileType: inferFileType(fourCC, ipodPath),
        });

        tOffset += mhitTotalSize;
      }
    } else if (mhsdType === 2 && listOffset + 12 <= buf.length && readTag(buf, listOffset) === 'mhlp') {
      const mhlpHeaderSize = buf.readUInt32LE(listOffset + 4);
      const playlistCount = buf.readUInt32LE(listOffset + 8);
      let pOffset = listOffset + mhlpHeaderSize;

      for (let i = 0; i < playlistCount && pOffset + 24 <= buf.length; i++) {
        if (readTag(buf, pOffset) !== 'mhyp') break;
        const mhypHeaderSize = buf.readUInt32LE(pOffset + 4);
        const mhypTotalSize = buf.readUInt32LE(pOffset + 8);
        const stringMhodCount = buf.readUInt32LE(pOffset + 12);
        const itemCount = buf.readUInt32LE(pOffset + 16);
        const isMaster = buf.readUInt8(pOffset + 20) === 1;
        const playlistId = buf.readBigUInt64LE(pOffset + 44).toString();

        let name = isMaster ? 'iPod Shuffle' : `Playlist ${i}`;
        let subOffset = pOffset + mhypHeaderSize;
        const pEnd = Math.min(pOffset + mhypTotalSize, buf.length);
        const trackIds: number[] = [];

        while (subOffset + 12 <= pEnd) {
          const childTag = readTag(buf, subOffset);
          const childHeaderSize = buf.readUInt32LE(subOffset + 4);
          const childTotalSize = buf.readUInt32LE(subOffset + 8);

          if (childTag === 'mhod') {
            const parsed = parseMhodString(buf, subOffset);
            if (parsed.type === 1 && parsed.value) {
              name = parsed.value;
            }
            subOffset += childTotalSize > 0 ? childTotalSize : Math.max(childHeaderSize, 16);
          } else if (childTag === 'mhip') {
            if (subOffset + 28 <= pEnd) {
              const trackId = buf.readUInt32LE(subOffset + 24);
              if (trackId > 0) trackIds.push(trackId);
            }
            subOffset += childTotalSize > 0 ? childTotalSize : Math.max(childHeaderSize, 28);
          } else {
            break;
          }
        }

        playlists.push({
          id: playlistId,
          name,
          isMaster,
          trackIds,
        });

        pOffset += mhypTotalSize;
      }
    }

    offset += mhsdTotalSize;
  }

  // Merge Play Counts file if present on iPod
  let syncedPlayCountsCount = 0;
  const playCountsPath = path.join(driveRoot, 'iPod_Control', 'iTunes', 'Play Counts');
  if (fs.existsSync(playCountsPath)) {
    try {
      const pcBuf = fs.readFileSync(playCountsPath);
      if (pcBuf.length >= 20 && readTag(pcBuf, 0) === 'mhdp') {
        const headerSize = pcBuf.readUInt32LE(4);
        const entrySize = pcBuf.readUInt32LE(8);
        const entryCount = pcBuf.readUInt32LE(12);
        const limit = Math.min(entryCount, tracks.length);
        for (let i = 0; i < limit; i++) {
          const eOff = headerSize + i * entrySize;
          if (eOff + 16 > pcBuf.length) break;
          const deltaPlay = pcBuf.readUInt32LE(eOff);
          const lastPlayedMac = pcBuf.readUInt32LE(eOff + 4);
          const newRating = pcBuf.readUInt32LE(eOff + 12);
          if (deltaPlay > 0) {
            tracks[i].playCount += deltaPlay;
            syncedPlayCountsCount += deltaPlay;
          }
          if (lastPlayedMac > 0) {
            tracks[i].lastPlayed = macToUnixMs(lastPlayedMac);
          }
          if (newRating > 0 && newRating <= 100) {
            tracks[i].rating = newRating;
          }
        }
      }
    } catch {
      // Ignore malformed Play Counts file
    }
  }

  return { tracks, playlists, syncedPlayCountsCount };
}

function buildMhodString(type: number, value: string): Buffer {
  const strBuf = Buffer.from(value, 'utf16le');
  const headerSize = 24;
  const subHeaderSize = 16;
  const totalSize = headerSize + subHeaderSize + strBuf.length;
  const buf = Buffer.alloc(totalSize);

  buf.write('mhod', 0, 'ascii');
  buf.writeUInt32LE(headerSize, 4);
  buf.writeUInt32LE(totalSize, 8);
  buf.writeUInt32LE(type, 12);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(0, 20);

  buf.writeUInt32LE(1, 24); // UTF-16LE encoding
  buf.writeUInt32LE(strBuf.length, 28);
  buf.writeUInt32LE(1, 32);
  buf.writeUInt32LE(0, 36);
  strBuf.copy(buf, 40);

  return buf;
}

function buildMhodPosition(position: number): Buffer {
  const totalSize = 44;
  const buf = Buffer.alloc(totalSize);
  buf.write('mhod', 0, 'ascii');
  buf.writeUInt32LE(24, 4);
  buf.writeUInt32LE(totalSize, 8);
  buf.writeUInt32LE(100, 12);
  buf.writeUInt32LE(position, 24);
  return buf;
}

function buildMhit(track: IpodTrack): Buffer {
  const mhods: Buffer[] = [
    buildMhodString(1, track.title || 'Untitled'),
    buildMhodString(2, ipodPathToLocation(track.ipodPath)),
    buildMhodString(3, track.album || 'Unknown Album'),
    buildMhodString(4, track.artist || 'Unknown Artist'),
  ];
  if (track.genre) {
    mhods.push(buildMhodString(5, track.genre));
  }
  const filetypeStr =
    track.fileType === 'M4A'
      ? 'AAC audio file'
      : track.fileType === 'WAV'
        ? 'WAV audio file'
        : track.fileType === 'AIFF'
          ? 'AIFF audio file'
          : 'MPEG audio file';
  mhods.push(buildMhodString(6, filetypeStr));

  const mhodsBuf = Buffer.concat(mhods);
  const headerSize = 0x184; // 388 bytes standard modern mhit header
  const totalSize = headerSize + mhodsBuf.length;
  const buf = Buffer.alloc(headerSize);

  buf.write('mhit', 0, 'ascii');
  buf.writeUInt32LE(headerSize, 4);
  buf.writeUInt32LE(totalSize, 8);
  buf.writeUInt32LE(mhods.length, 12);
  buf.writeUInt32LE(track.id, 16);
  buf.writeUInt32LE(1, 20); // visible

  const fourCC =
    track.fileType === 'M4A'
      ? 'M4A '
      : track.fileType === 'WAV'
        ? 'WAV '
        : track.fileType === 'AIFF'
          ? 'AIFF'
          : 'MP3 ';
  buf.write(fourCC, 24, 'ascii');
  buf.writeUInt8(0, 28); // type1
  buf.writeUInt8(track.fileType === 'MP3' ? 1 : 0, 29); // type2
  buf.writeUInt8(0, 30); // compilation
  buf.writeUInt8(Math.min(100, Math.max(0, track.rating || 0)), 31);

  const nowMac = unixMsToMac(Date.now());
  buf.writeUInt32LE(nowMac, 32); // lastModified
  buf.writeUInt32LE(track.fileSize >>> 0, 36);
  buf.writeUInt32LE(Math.max(0, Math.round(track.durationMs)) >>> 0, 40);
  buf.writeUInt32LE(track.trackNumber || 0, 44);
  buf.writeUInt32LE(0, 48);
  buf.writeUInt32LE(track.year || 0, 52);
  buf.writeUInt32LE(track.bitrate || 192, 56);
  buf.writeUInt32LE(((track.sampleRate || 44100) * 0x10000) >>> 0, 60);
  buf.writeUInt32LE(0, 64); // volume
  buf.writeUInt32LE(0, 68); // startTime
  buf.writeUInt32LE(0, 72); // stopTime
  buf.writeUInt32LE(0, 76); // soundCheck
  buf.writeUInt32LE(track.playCount || 0, 80);
  buf.writeUInt32LE(track.playCount || 0, 84);
  buf.writeUInt32LE(unixMsToMac(track.lastPlayed), 88);
  buf.writeUInt32LE(1, 92); // discNumber
  buf.writeUInt32LE(1, 96); // totalDiscs
  buf.writeUInt32LE(0, 100); // userID
  buf.writeUInt32LE(unixMsToMac(track.dateAdded || Date.now()), 104);
  buf.writeUInt32LE(0, 108); // bookmarkTime
  buf.writeBigUInt64LE(BigInt(track.id), 112); // dbid
  buf.writeUInt8(0, 120); // checked
  buf.writeUInt8(Math.min(100, Math.max(0, track.rating || 0)), 121);
  buf.writeUInt8(2, 168); // hasArtwork = 2 (no artwork)
  buf.writeBigUInt64LE(BigInt(track.id), 172); // dbid2
  buf.writeUInt32LE(1, 208); // mediaType = 1 (Audio)

  return Buffer.concat([buf, mhodsBuf]);
}

function buildMhyp(playlist: IpodPlaylist, validTrackIds: Set<number>): Buffer {
  const filteredTrackIds = playlist.trackIds.filter((id) => validTrackIds.has(id));
  const titleMhod = buildMhodString(1, playlist.name || 'Playlist');
  const mhips = filteredTrackIds.map((trackId, index) => {
    const posMhod = buildMhodPosition(index);
    const mhipHeader = Buffer.alloc(0x4c);
    mhipHeader.write('mhip', 0, 'ascii');
    mhipHeader.writeUInt32LE(0x4c, 4);
    mhipHeader.writeUInt32LE(0x4c + posMhod.length, 8);
    mhipHeader.writeUInt32LE(1, 12); // mhodCount
    mhipHeader.writeUInt32LE(0, 16);
    mhipHeader.writeUInt32LE(index + 1, 20); // groupID
    mhipHeader.writeUInt32LE(trackId, 24);
    mhipHeader.writeUInt32LE(unixMsToMac(Date.now()), 28);
    return Buffer.concat([mhipHeader, posMhod]);
  });

  const childrenBuf = Buffer.concat([titleMhod, ...mhips]);
  const headerSize = 0x6c;
  const totalSize = headerSize + childrenBuf.length;
  const buf = Buffer.alloc(headerSize);

  buf.write('mhyp', 0, 'ascii');
  buf.writeUInt32LE(headerSize, 4);
  buf.writeUInt32LE(totalSize, 8);
  buf.writeUInt32LE(1, 12); // string mhod count
  buf.writeUInt32LE(filteredTrackIds.length, 16); // mhip count
  buf.writeUInt8(playlist.isMaster ? 1 : 0, 20);
  buf.writeUInt32LE(unixMsToMac(Date.now()), 24);
  let plIdBig: bigint;
  try {
    plIdBig = BigInt(playlist.id);
  } catch {
    plIdBig = BigInt(Date.now());
  }
  buf.writeBigUInt64LE(plIdBig, 44);

  return Buffer.concat([buf, childrenBuf]);
}

export function writeITunesDB(
  driveRoot: string,
  tracks: IpodTrack[],
  playlists: IpodPlaylist[]
): void {
  const itunesDir = path.join(driveRoot, 'iPod_Control', 'iTunes');
  fs.mkdirSync(itunesDir, { recursive: true });

  // Ensure a master playlist exists
  const validTrackIds = new Set(tracks.map((t) => t.id));
  const masterPlaylist: IpodPlaylist = {
    id: playlists.find((p) => p.isMaster)?.id || '1000000001',
    name: 'iPod Shuffle',
    isMaster: true,
    trackIds: tracks.map((t) => t.id),
  };
  const userPlaylists = playlists.filter((p) => !p.isMaster);
  const allPlaylists = [masterPlaylist, ...userPlaylists];

  // Build Track List (mhsd type 1 -> mhlt -> mhit[])
  const mhits = tracks.map(buildMhit);
  const mhltHeader = Buffer.alloc(0x5c);
  mhltHeader.write('mhlt', 0, 'ascii');
  mhltHeader.writeUInt32LE(0x5c, 4);
  mhltHeader.writeUInt32LE(tracks.length, 8);
  const mhltBuf = Buffer.concat([mhltHeader, ...mhits]);

  const mhsd1Header = Buffer.alloc(0x60);
  mhsd1Header.write('mhsd', 0, 'ascii');
  mhsd1Header.writeUInt32LE(0x60, 4);
  mhsd1Header.writeUInt32LE(0x60 + mhltBuf.length, 8);
  mhsd1Header.writeUInt32LE(1, 12);
  const mhsd1Buf = Buffer.concat([mhsd1Header, mhltBuf]);

  // Build Playlist List (mhsd type 2 -> mhlp -> mhyp[])
  const mhyps = allPlaylists.map((p) => buildMhyp(p, validTrackIds));
  const mhlpHeader = Buffer.alloc(0x5c);
  mhlpHeader.write('mhlp', 0, 'ascii');
  mhlpHeader.writeUInt32LE(0x5c, 4);
  mhlpHeader.writeUInt32LE(allPlaylists.length, 8);
  const mhlpBuf = Buffer.concat([mhlpHeader, ...mhyps]);

  const mhsd2Header = Buffer.alloc(0x60);
  mhsd2Header.write('mhsd', 0, 'ascii');
  mhsd2Header.writeUInt32LE(0x60, 4);
  mhsd2Header.writeUInt32LE(0x60 + mhlpBuf.length, 8);
  mhsd2Header.writeUInt32LE(2, 12);
  const mhsd2Buf = Buffer.concat([mhsd2Header, mhlpBuf]);

  // Build mhbd
  const mhbdHeaderSize = 0x68;
  const totalSize = mhbdHeaderSize + mhsd1Buf.length + mhsd2Buf.length;
  const mhbdHeader = Buffer.alloc(mhbdHeaderSize);
  mhbdHeader.write('mhbd', 0, 'ascii');
  mhbdHeader.writeUInt32LE(mhbdHeaderSize, 4);
  mhbdHeader.writeUInt32LE(totalSize, 8);
  mhbdHeader.writeUInt32LE(1, 12);
  mhbdHeader.writeUInt32LE(0x30, 16); // version 48
  mhbdHeader.writeUInt32LE(2, 20); // 2 mhsd children
  mhbdHeader.writeBigUInt64LE(BigInt(0x123456789abcdef0n), 24);
  mhbdHeader.writeUInt16LE(2, 32);

  const fullDb = Buffer.concat([mhbdHeader, mhsd1Buf, mhsd2Buf]);
  fs.writeFileSync(path.join(itunesDir, 'iTunesDB'), fullDb);
}
