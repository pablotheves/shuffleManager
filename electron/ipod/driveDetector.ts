import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';

export interface DetectedIpodDrive {
  driveLetter: string; // e.g. "D:\\"
  deviceName: string;
  totalBytes: number;
  freeBytes: number;
}

const DRIVE_LETTERS = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const volumeNameCache = new Map<string, string>();

function getVolumeLabel(driveRoot: string): Promise<string> {
  if (volumeNameCache.has(driveRoot)) {
    return Promise.resolve(volumeNameCache.get(driveRoot)!);
  }
  const letter = driveRoot.replace(/[:\\]/g, '');
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', `(Get-Volume -DriveLetter '${letter}').FileSystemLabel`],
      { timeout: 1500 },
      (err, stdout) => {
        const label = !err && stdout ? stdout.trim() : '';
        const finalName = label || `iPod Shuffle (${letter}:)`;
        volumeNameCache.set(driveRoot, finalName);
        resolve(finalName);
      }
    );
  });
}

export async function detectConnectedIpod(): Promise<DetectedIpodDrive | null> {
  for (const letter of DRIVE_LETTERS) {
    const driveRoot = `${letter}:\\`;
    const ipodControlPath = path.join(driveRoot, 'iPod_Control');
    try {
      if (fs.existsSync(ipodControlPath)) {
        const stats = fs.statfsSync(driveRoot);
        const totalBytes = Number(stats.blocks) * Number(stats.bsize);
        const freeBytes = Number(stats.bavail) * Number(stats.bsize);
        const deviceName = await getVolumeLabel(driveRoot);
        return {
          driveLetter: driveRoot,
          deviceName,
          totalBytes,
          freeBytes,
        };
      }
    } catch {
      // Drive not ready or inaccessible
    }
  }
  return null;
}

export function clearVolumeCache(driveRoot?: string): void {
  if (driveRoot) volumeNameCache.delete(driveRoot);
  else volumeNameCache.clear();
}
