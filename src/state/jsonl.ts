import { readFileSync, existsSync } from 'node:fs';


export function readJsonl<T>(path: string, deps?: { onTorn?: (fileName: string, bytes: number) => void } | null): T[] {
  if (!existsSync(path)) {
    return [];
  }
  const content = readFileSync(path, 'utf8');
  if (!content) {
    return [];
  }

  const lines = content.split('\n');
  // Remove trailing empty line if it exists
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  const results: T[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (line.trim() === '') continue;

    try {
      const parsed = JSON.parse(line);
      if (Array.isArray(parsed)) {
        results.push(parsed as T);
      } else {
        results.push(parsed);
      }
    } catch (err) {
      const fileName = path.split('/').pop() ?? 'unknown';
      if (i === lines.length - 1 && deps?.onTorn) {
        const lineLen = line ? Buffer.byteLength(line) : 0;
        deps.onTorn(fileName, lineLen);
      } else if (!(i === lines.length - 1)) {
        throw new Error(`Corrupt JSONL line ${i + 1} ${fileName}`);
      }
    }
  }

  return results;
}
