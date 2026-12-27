import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P2-219 (ADR-029 point 11): the policy refuses an action on candidate data that names no job for a recruiter in
// a group, on her own jobs too. So every web entry point on such an action names one: `workspaceAction`'s `resource`,
// or the third argument of a direct `authorize`. One that names none is the 403 page for her.

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const webSrc = join(repoRoot, 'apps', 'web', 'src');

/** Entry points that truly need no job, as `<file>:<action>`, each with its reason. The one place one is written. */
export const NO_JOB_NEEDED: Record<string, string> = {};

/** `CANDIDATE_DATA_ACTIONS`, read from the permission map's source. */
export const candidateDataActions = (permissions: string): string[] =>
  Array.from(
    (/CANDIDATE_DATA_ACTIONS[^=]*=\s*\[([^\]]*)\]/.exec(permissions)?.[1] ?? '').matchAll(/'([\w.]+)'/g),
    (m) => m[1] ?? '',
  );

/** The call's text from its opening parenthesis to the matching close. */
const callFrom = (source: string, open: number): string => {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '(') depth++;
    else if (source[i] === ')' && --depth === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
};

/**
 * The actions of `actions` a source authorises with no job: a `workspaceAction`, `mcpTool` or `mcpWriteTool` whose
 * options have no `resource`, and an `authorize(ctx, '<action>')` with no third argument.
 */
// shortcut: text, not types: an action passed as a variable, or a `resource` that is only a word in a comment inside
// the call, is not seen. Parse the call if either ever hides one.
export const unnamedJobs = (source: string, actions: readonly string[]): string[] =>
  [...source.matchAll(/\b(workspaceAction|mcpTool|mcpWriteTool|authorize)\(/g)].flatMap((match) => {
    const kind = match[1] ?? '';
    const call = callFrom(source, match.index + kind.length);
    const action = /^\(\s*(?:\w+,\s*)?'([\w.]+)'/.exec(call)?.[1];
    if (!action || !actions.includes(action)) return [];
    const names = kind === 'authorize' ? /^\(\s*\w+,\s*'[\w.]+'\s*,\s*\S/.test(call) : /\bresource\b/.test(call);
    return names ? [] : [action];
  });

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
  });

describe('web entry points on candidate data name a job (AIV-P2-219)', () => {
  const actions = candidateDataActions(
    readFileSync(join(repoRoot, 'modules', 'workspaces', 'src', 'domain', 'permissions.ts'), 'utf8'),
  );

  // SAFETY: mutation check: removed `resource` from the gap preview action (gapRequests.ts) -> this test failed
  // naming features/job-evidence/services/gapRequests.ts:candidate.create
  it('every workspaceAction and direct authorize on a candidate data action names a job, or is exempted with a reason', () => {
    expect(actions).toContain('candidate.create');
    expect(actions).toContain('file.upload');
    const missing = sourceFiles(webSrc).flatMap((file) =>
      unnamedJobs(readFileSync(file, 'utf8'), actions)
        .map((action) => `${file.slice(webSrc.length + 1)}:${action}`)
        .filter((entry) => !NO_JOB_NEEDED[entry]?.trim()),
    );
    expect(missing).toEqual([]);
  });

  it('finds an action that names no job, and passes one that does', () => {
    const list = ['candidate.create', 'candidate.archive'];
    expect(
      unnamedJobs(
        `const add = workspaceAction(
  'candidate.create',
  async (ctx, input) => getIntake().add(ctx, input),
  { input: schema },
);`,
        list,
      ),
    ).toEqual(['candidate.create']);
    expect(
      unnamedJobs(
        `const add = workspaceAction('candidate.create', async (ctx, input) => add(ctx, input), { input: schema, resource: jobAddedTo });`,
        list,
      ),
    ).toEqual([]);
    expect(unnamedJobs(`await getWorkspaces().authorize(ctx, 'candidate.archive');`, list)).toEqual([
      'candidate.archive',
    ]);
    expect(
      unnamedJobs(`await getWorkspaces().authorize(ctx, 'candidate.archive', await jobOf(ctx, input));`, list),
    ).toEqual([]);
    // An action outside the list is not this test's.
    expect(unnamedJobs(`workspaceAction('job.create', handler, { input: schema })`, list)).toEqual([]);
  });

  it('an exemption is for an entry point that still names no job', () => {
    for (const entry of Object.keys(NO_JOB_NEEDED)) {
      const [file = '', action = ''] = entry.split(':');
      expect(unnamedJobs(readFileSync(join(webSrc, file), 'utf8'), actions), entry).toContain(action);
    }
  });
});
