import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { scenarios, type Scenario } from './golden.ts';

// AIV-P1-536: the task by scenario grid of the golden set. An empty cell is not applicable, with a reason
// (coverage.yaml). coverage.test.ts holds it; summarise.ts counts it for the operator (AIV-P1-741).

const cell = z
  .object({ notApplicable: z.string('not applicable needs a reason').min(1, 'not applicable needs a reason') })
  .strict();
export const declarations = z
  .object({
    cases: z.record(z.string(), z.record(z.string(), z.array(z.enum(scenarios)))),
    cells: z.record(z.string(), z.partialRecord(z.enum(scenarios), cell)),
  })
  .strict();
export type Declarations = z.infer<typeof declarations>;
export type Tagged = Map<string, { id: string; covers?: Scenario[] | undefined }[]>;

export const words: Partial<Record<Scenario, string>> = {
  'injection-cv': 'injection in a CV',
  'injection-repository': 'injection in a repository',
  'injection-document': 'injection in a document',
  'injection-reference': 'injection in a reference',
  'very-long-input': 'very long input',
};

export function coverage(golden: Tagged, declared: Declarations) {
  const problems: string[] = [];
  for (const task of new Set([...Object.keys(declared.cases), ...Object.keys(declared.cells)]))
    if (!golden.has(task)) problems.push(`coverage.yaml names no such task: ${task}`);
  const grid = [...golden].map(([task, cases]) => {
    for (const id of Object.keys(declared.cases[task] ?? {}))
      if (!cases.some((c) => c.id === id)) problems.push(`coverage.yaml names no such case: ${task}/${id}`);
    const row = scenarios.map((scenario) => {
      const n = cases.filter(
        (c) => c.covers?.includes(scenario) || declared.cases[task]?.[c.id]?.includes(scenario),
      ).length;
      const listed = declared.cells[task]?.[scenario];
      const name = `${task} × ${words[scenario] ?? scenario}`;
      if (n > 0) {
        if (listed) problems.push(`${name}: marked not applicable but a case covers it: remove the mark`);
        return String(n);
      }
      if (!listed) {
        problems.push(`${name}: no case`);
        return 'EMPTY';
      }
      return 'n/a';
    });
    return { task, row };
  });
  return { grid, problems };
}

/** coverage.yaml in `dir`, the golden set's declared tags and not-applicable cells. */
export const declaredIn = (dir: string) => declarations.parse(parse(readFileSync(join(dir, 'coverage.yaml'), 'utf8')));
