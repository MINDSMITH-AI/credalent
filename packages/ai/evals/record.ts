import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, parse, parseDocument, type Node, type Scalar } from 'yaml';
import { ContentFiltered } from '../src/client.ts';
import { goldenCase } from './golden.ts';
import { judgePrompt, promptOf, suggestionPrompt, type OnCase } from './run.ts';

// `--live --record` (AIV-P1-110): a case's live answer and stamps, written into its own YAML file.

/** The file with only its `recorded` block replaced; the new case is validated, then renamed into place. */
function write(path: string, changes: Record<string, unknown>) {
  const source = readFileSync(path, 'utf8');
  const doc = parseDocument<Node, false>(source);
  const block = doc.get('recorded', true) as Node;
  const pairs = (doc.contents as unknown as { items: { key: Scalar; value: Node }[] }).items;
  const pair = pairs.find((p) => p.key.value === 'recorded');
  const [start, end] = [pair?.key.range?.[0], pair?.value.range?.[2]];
  if (start === undefined || end === undefined) throw new Error('no recorded block');
  for (const [key, value] of Object.entries(changes))
    if (value === undefined) doc.deleteIn(['recorded', key]);
    else doc.setIn(['recorded', key], doc.createNode(value));
  // Spliced by range: the document's own toString reflows the input, sources and expected blocks too.
  // No folding: Prettier rejects where this library breaks a long scalar, and accepts a long line.
  const written = new Document({ recorded: block }).toString({ lineWidth: 0, singleQuote: true });
  const next = source.slice(0, start) + written + source.slice(end);
  goldenCase.parse(parse(next));
  writeFileSync(`${path}.tmp`, next);
  renameSync(`${path}.tmp`, path);
}

/**
 * Writes each case the live run answered, and prints its id. A case that threw keeps its file, so it stays stale
 * (AGENTS.md 3.7). Lines hold ids and error names only (AGENTS.md 1.2).
 */
export const recorder =
  (dir: string, log: (line: string) => void): OnCase =>
  async (task, golden, result, reply) => {
    const expected = golden.expected.contentFiltered;
    const refused = !!expected && reply.error instanceof ContentFiltered && reply.error.category === expected;
    // An answer where a refusal was expected is still what the prompt produced: written, and failed in the open.
    const answered = 'output' in reply && (!!expected || !result.error);
    try {
      if (!refused && !answered)
        throw reply.error ?? Object.assign(new Error(), { name: result.error?.split(':')[0] ?? 'error' });
      const prompt = await promptOf(task, golden);
      write(join(dir, task, `${golden.id}.yaml`), {
        promptVersion: prompt?.version,
        promptHash: prompt?.hash,
        output: refused ? null : reply.output,
        judge: reply.verdict,
        judgePrompt: reply.verdict && judgePrompt.id,
        contentFiltered: refused ? expected : undefined,
        matches: result.matches,
        suggestions: result.suggestions && { judge: suggestionPrompt.id, verdicts: result.suggestions },
      });
      log(`RECORDED ${task} ${golden.id}`);
    } catch (error) {
      const name = error instanceof Error ? error.name : 'error';
      // A failed write fails the run too.
      Object.assign(result, { passed: false, error: result.error ?? name });
      log(`NOT RECORDED ${task} ${golden.id}: ${name}`);
    }
  };
