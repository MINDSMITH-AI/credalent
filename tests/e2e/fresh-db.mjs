// A fresh, migrated database for a local end-to-end run (AIV-P1-729): seed.ts creates the synthetic cast and does not
// check what is there, so a second run on the same database doubles its workspaces and a few specs then fail.
// Usage: node tests/e2e/fresh-db.mjs [name]; then run pnpm e2e with the E2E_DATABASE_URL it prints.
// Local only: it drops the database it is given, and refuses any host but localhost.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const name = process.argv[2] ?? 'credalent_e2e';
if (!/^[a-z0-9_]+$/.test(name) || name === 'aivera') throw new Error('usage: node fresh-db.mjs [name], not "aivera"');
const port = process.env.PGPORT ?? '5432';
const url = (user, database) => `postgres://${user}:local_dev_only@localhost:${port}/${database}`;
const packageDb = fileURLToPath(new URL('../../packages/db/', import.meta.url));
const { default: postgres } = await import(createRequire(packageDb).resolve('postgres'));

const admin = postgres(url('aivera', 'postgres'), { max: 1, onnotice: () => {} });
await admin.unsafe(`drop database if exists ${name} with (force)`);
await admin.unsafe(`create database ${name} owner aivera_migrator`);
await admin.unsafe(`grant all on database ${name} to aivera_app`);
await admin.end();
const fresh = postgres(url('aivera', name), { max: 1 });
await fresh.unsafe('create extension if not exists vector');
await fresh.end();
execFileSync('node', ['src/cli.ts', 'migrate'], {
  cwd: packageDb,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_MIGRATOR_URL: url('aivera_migrator', name) },
});
process.stdout.write(`E2E_DATABASE_URL=${url('aivera_app', name)}\n`);
