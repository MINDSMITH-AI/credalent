// `APP_ENV=local pnpm --filter @credalent/evidence cv:accuracy [--paid] [--out <folder>] [--sample]` (AIV-P1-756): how
// well a CV is read, by kind, on the 100 synthetic CVs of cases.ts. Without --paid it calls no service: it measures the
// free reader and prints what the paid run would cost. --paid runs each CV through the worker's own steps
// (cvStepCounts.ts) on Document Intelligence and the model, which costs money: only on the owner's word.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readLocally } from '../../src/infrastructure/localLayout.ts';
import { CONTENT_TYPES, countCv, portsFromEnv, type CountPorts } from '../cvStepCounts.ts';
import { CASES, type Case } from './cases.ts';
import { render } from './render.ts';
import { FIELDS, outOfOrder, perKind, scoreClaims } from './score.ts';

/** USD list prices in UAE North, 27 Dec 2026: a page of `prebuilt-layout` with its font add-on, and the model's tokens. */
export const PRICE = { page: 0.016, tokens: 1.6 / 1_000_000 };
/** A CV's model call, for the estimate only: every token at the dearer output price, so it errs high. */
const TOKENS_PER_CV = 8000;

/** The pages in a file, which is what Document Intelligence charges for; a Word file here is one. */
export const pagesOf = (data: Buffer) => data.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 1;
export type File = { case: Case; name: string; data: Buffer };

export async function measure(input: {
  env: Record<string, string | undefined>;
  paid: boolean;
  files: AsyncIterable<File>;
  ports: () => CountPorts;
  write: (line: string) => void;
}): Promise<number> {
  const { write } = input;
  if (input.env['APP_ENV'] !== 'local') {
    write('cv:accuracy runs only with APP_ENV=local (a developer machine).');
    return 2;
  }
  const files: File[] = [];
  const free: { case: Case; pages: number; read: boolean; broken: number }[] = [];
  for await (const file of input.files) {
    files.push(file);
    const layout = await readLocally(file.data);
    free.push({
      case: file.case,
      pages: pagesOf(file.data),
      read: !!layout,
      broken: layout ? outOfOrder(file.case, layout.content).length : 0,
    });
  }
  const read = free.filter((f) => f.read);
  const broken = read.filter((f) => f.broken);
  write(`Free reader · measured on ${files.length} synthetic files`);
  for (const line of perKind(free, (rows) => {
    const accepted = rows.filter((r) => r.read);
    return `${accepted.length} read for free, ${accepted.filter((r) => r.broken).length} of them incomplete or out of order`;
  }))
    write(line);
  write(
    `total        ${files.length} files · ${read.length} read for free, ${broken.length} incomplete or out of order`,
  );
  const pages = free.filter((f) => !f.read).reduce((sum, f) => sum + f.pages, 0);
  const cost = pages * PRICE.page + files.length * TOKENS_PER_CV * PRICE.tokens;
  write(`Paid run · estimate about USD ${cost.toFixed(2)} (${pages} pages, ${files.length} model calls, list prices)`);
  if (!input.paid) {
    write('Not run. Add --paid to run it, on the owner’s word only.');
    return broken.length ? 1 : 0;
  }

  const ports = input.ports();
  const rows: { case: Case; ok: boolean; tokens: number; score: ReturnType<typeof scoreClaims> }[] = [];
  for (const file of files) {
    const contentType = CONTENT_TYPES[file.name.split('.').at(-1) ?? ''] ?? '';
    // The free reader first, as the worker does.
    const analyze: CountPorts['analyze'] = async (data, type) =>
      (await readLocally(Buffer.from(data))) ?? ports.analyze(data, type);
    const row = await countCv({ data: file.data, contentType }, { ...ports, analyze });
    const ok = row.outcome === 'ok';
    rows.push({
      case: file.case,
      ok,
      tokens: row.tokens,
      score: scoreClaims(file.case, ok ? row.name : null, row.claims),
    });
  }
  write(`Whole read · measured on ${rows.length} synthetic files · found/missed/wrong`);
  const totals = (own: typeof rows) => {
    const sums = FIELDS.map((field) => {
      const sum = (key: 'found' | 'missed' | 'wrong') => own.reduce((n, r) => n + r.score[field][key], 0);
      return `${field} ${sum('found')}/${sum('missed')}/${sum('wrong')}`;
    });
    return `${own.filter((r) => !r.ok).length} not read · ${sums.join(' · ')}`;
  };
  for (const line of perKind(rows, totals)) write(line);
  const tokens = rows.reduce((sum, r) => sum + r.tokens, 0);
  write(`total        ${rows.length} files · ${totals(rows)}`);
  write(
    `Cost at list prices: at most USD ${((pages * PRICE.page + tokens * PRICE.tokens) / rows.length).toFixed(4)} a CV (${tokens} tokens)`,
  );
  return broken.length ? 1 : 0;
}

/** The files as they are drawn, also kept in `folder` when one is given. */
async function* drawn(cases: Case[], folder: string | undefined): AsyncGenerator<File> {
  if (folder) await mkdir(folder, { recursive: true });
  for await (const file of render(cases)) {
    if (folder) await writeFile(join(folder, file.name), file.data);
    yield file;
  }
}

/** One of each kind but the two that take the scan's path again: the files kept in `sample/`, which CI reads. */
export const SAMPLE = CASES.filter((c) => c.id.endsWith('-01') && !['arabic-scan', 'phone-photo'].includes(c.kind));

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      paid: { type: 'boolean', default: false },
      sample: { type: 'boolean', default: false },
      out: { type: 'string' },
    },
  });
  const out = values.sample
    ? join(import.meta.dirname, 'sample')
    : values.out && resolve(process.env['INIT_CWD'] ?? process.cwd(), values.out);
  process.exitCode = await measure({
    env: process.env,
    paid: values.paid,
    files: drawn(values.sample ? SAMPLE : CASES, out),
    ports: () => portsFromEnv(process.env),
    write: (line) => process.stdout.write(`${line}\n`),
  });
}
