import { join } from 'node:path';

export type MigratableModule = {
  /** The PostgreSQL schema; a module's folder under modules/ is the same name with `-` for `_` (search: packages/ai). */
  name: string;
  /** Absolute path of the module root (holds drizzle.config.ts). */
  dir: string;
};

export const migrationsFolder = (module: MigratableModule) => join(module.dir, 'src', 'infrastructure', 'migrations');

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const moduleAt = (name: string): MigratableModule => ({
  name,
  dir: join(repoRoot, 'modules', name.replaceAll('_', '-')),
});

/**
 * Every module with migrations, in the order `pnpm db:migrate` applies them (ADR-004): platform modules first
 * (audit, workspaces, identity), then the rest. A module ticket adds its line here in the PR that creates the module.
 */
export const MODULES: MigratableModule[] = [
  'audit',
  'workspaces',
  'identity',
  // Before every module whose job-scope policy reads jobs.job (AIV-P1-410).
  'jobs',
  'candidates',
  'intake',
  'evidence',
  'assessment',
  'candidate_accounts',
  'billing',
  'ops',
  'notifications',
  'support',
  'files',
  'interviews',
  'decisions',
  'assistant',
  'insights',
]
  .map(moduleAt)
  // search.chunk (AIV-P0-030) is owned by the AI platform package, not a module; empty since AIV-P1-794.
  .concat({ name: 'search', dir: join(repoRoot, 'packages', 'ai') });
