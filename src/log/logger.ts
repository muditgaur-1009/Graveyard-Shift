import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { isoLocal } from './time.ts';
import { scrub } from './scrub.ts';

export type LogAgent = 'NIGHT' | 'SCOUT' | 'TRIAGE' | 'FIXER' | 'REVIEWER' | 'GATE' | 'REPORTER';

export type LogFields = {
  agent: LogAgent;
  say: string;
  item?: string;
  queue?: number;
  in_flight?: number;
  done?: number;
  spend?: number;
  model?: string;
  tirion?: string;
  target?: string;
  duration?: string;
  restarts?: number;
  human_input?: number | string;
  human_inputs?: number;
  n?: number;
  cause?: string;
  replayed?: number;
  skipped_finished?: number;
  at?: string;
  [key: string]: unknown;
};

export function createRunLogger({
  dir,
  tz,
  secrets,
  now = () => new Date(),
}: {
  dir: string;
  tz: string;
  secrets: string[];
  now?: () => Date;
}) {
  const logPath = join(dir, 'night-shift.log');
  const jsonlPath = join(dir, 'events.jsonl');

  function log(kind: string, fields: LogFields) {
    const ts = isoLocal(now(), tz);
    const event = { ts, kind, ...fields };
    const jsonLine = scrub(JSON.stringify(event), secrets) + '\n';

    const kindPadded = kind.padEnd(8);
    const item = (fields.item ?? '').padEnd(20);
    const rest = Object.entries(fields)
      .filter(([k]) => k !== 'agent' && k !== 'say' && k !== 'item')
      .map(([k, v]) => {
        if (typeof v === 'object' && v !== null) {
          return `${k}=${JSON.stringify(v)}`;
        }
        return `${k}=${v}`;
      })
      .join(' ');

    const humanLine =
      scrub(
        `${ts} ${kindPadded} ${item} ${fields.say}${rest ? ' ' + rest : ''}`,
        secrets,
      ).trimEnd() + '\n';

    appendFileSync(logPath, humanLine);
    appendFileSync(jsonlPath, jsonLine);
  }

  return {
    event: (kind: string, fields: LogFields) => log(kind, fields),
    heartbeat: (stats: { queue: number; inFlight: number; done: number; spend: number }) =>
      log('HEARTBEAT', {
        agent: 'NIGHT',
        say: `HEARTBEAT queue=${stats.queue} in_flight=${stats.inFlight} done=${stats.done} spend=$${stats.spend.toFixed(2)}`,
        queue: stats.queue,
        in_flight: stats.inFlight,
        done: stats.done,
        spend: stats.spend,
      }),
    runStart: (opts: { model?: string; tirion?: string; target?: string }) =>
      log('RUN START', {
        agent: 'NIGHT',
        say: `RUN START human_input=${opts.model ? 0 : 1}`,
        human_input: opts.model ? 'disabled' : 0,
        model: opts.model ?? 'disabled',
        tirion: opts.tirion ?? 'disabled',
        target: opts.target ?? '',
      }),
    runEnd: (stats: { duration: string; restarts: number; humanInputs: number }) =>
      log('RUN END', {
        agent: 'NIGHT',
        say: `RUN END duration=${stats.duration} restarts=${stats.restarts} human_inputs=${stats.humanInputs}`,
        duration: stats.duration,
        restarts: stats.restarts,
        human_input: stats.humanInputs ?? 0,
        human_inputs: stats.humanInputs ?? 0,
      }),
    restart: (opts: { n?: number; cause?: string }) => {
      const n = opts.n ?? 1;
      log('RESTART', {
        agent: 'NIGHT',
        say: `RESTART ${n}x due to ${opts.cause ?? 'unknown'}`,
        n: n,
        cause: opts.cause,
        human_input: 0,
      });
    },
    resume: (opts: { item?: string; at?: string; replayed?: number; skippedFinished?: number }) => {
      log('RESUME', {
        agent: 'NIGHT',
        say: `RESUME ${opts.item ?? 'idle'} @ ${opts.at ?? 'unknown'}`,
        item: opts.item,
        at: opts.at,
        replayed: opts.replayed,
        skipped_finished: opts.skippedFinished,
        human_input: 0,
      });
    },
  };
}
