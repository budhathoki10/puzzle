import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { verifyReplay } from '../src/engine/replay';
import { TERMINAL, type RunRecord } from '../src/shared/types';
export const validId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
export class RunStore {
  constructor(readonly directory: string) {}
  async save(run: RunRecord) {
    if (!validId(run.id) || !TERMINAL.includes(run.status)) throw new Error('Cannot persist unfinished or invalid run');
    verifyReplay(run);
    await mkdir(this.directory, { recursive: true });
    const file = path.join(this.directory, `${run.id}.json`), temp = `${file}.tmp`;
    await writeFile(temp, JSON.stringify(run, null, 2), { mode: 0o600 }); await rename(temp, file);
  }
  async get(id: string): Promise<RunRecord | null> {
    if (!validId(id)) return null;
    try {
      const run = JSON.parse(await readFile(path.join(this.directory, `${id}.json`), 'utf8')) as RunRecord;
      verifyReplay(run); return run;
    } catch { return null; }
  }
  async list(): Promise<RunRecord[]> {
    let files: string[];
    try { files = await readdir(this.directory); } catch { return []; }
    const runs: RunRecord[] = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const run = await this.get(file.slice(0, -5)); if (run) runs.push(run);
    }
    return runs.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 40);
  }
}
