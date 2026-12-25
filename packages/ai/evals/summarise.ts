// pnpm ai:eval:summary [<results.json>] (AIV-P1-741). With no file: runs the recorded eval (free, offline) and writes
// summary.json's recorded section. With the `ai-eval-live-<sha>` artifact of a hand-started run: writes its live section.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { recordedResults, reduce } from './reduce.ts';
import { summarySchema } from './summary.ts';

const out = join(import.meta.dirname, 'summary.json');
const current = existsSync(out) ? summarySchema.parse(JSON.parse(readFileSync(out, 'utf8'))) : {};
const [file] = process.argv.slice(2);
// pnpm runs the script in the package folder; a relative path is the caller's.
const input: unknown = file
  ? JSON.parse(readFileSync(resolve(process.env['INIT_CWD'] ?? '.', file), 'utf8'))
  : await recordedResults(
      process.env['GITHUB_SHA'] ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    );
writeFileSync(out, `${JSON.stringify(reduce(current, input), null, 2)}\n`);
process.stdout.write(`Wrote ${out}\n`);
