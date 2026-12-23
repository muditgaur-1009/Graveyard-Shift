import {
  writeFileSync,
  readFileSync,
  renameSync,
  fsyncSync,
  openSync,
  closeSync,
  existsSync,
} from 'node:fs';
import { dirname } from 'node:path';

export function writeJsonAtomic(path: string, value: unknown): void {
  const tmpPath = path + '.tmp';
  writeFileSync(tmpPath, JSON.stringify(value, null, 2));

  const fd = openSync(tmpPath, 'r+');
  fsyncSync(fd);
  closeSync(fd);

  renameSync(tmpPath, path);

  // fsync the directory to ensure the rename is durable
  const dirFd = openSync(dirname(path), 'r');
  fsyncSync(dirFd);
  closeSync(dirFd);
}

export function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) {
    return fallback;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return fallback;
  }
}
