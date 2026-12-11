import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(import.meta.dirname, '..', '..', '..', 'apps', 'web', 'src');
const files = (dir: string) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isFile() ? [join(dir, e.name)] : []));
const isCode = (f: string) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f);

// AIV-P1-401 (Z-17): a client component that imports server code would bundle it into the browser; `server-only` makes
// the build fail instead. Every `src/server` file carries it, and so does every feature service that is not a server
// action file ('use server') and reaches the server modules.
// SAFETY: mutation check: removed the import from server/db.ts -> this test failed (db.ts listed)
describe('server-only (AIV-P1-401)', () => {
  it('is imported by every src/server file and every non-action feature service that reaches src/server', () => {
    const serverFiles = files(join(src, 'server')).filter(isCode);
    const services = readdirSync(join(src, 'features')).flatMap((f) => {
      try {
        return files(join(src, 'features', f, 'services')).filter(isCode);
      } catch {
        return [];
      }
    });
    const needs = (file: string, text: string) =>
      file.startsWith(join(src, 'server')) ||
      (!/^(?:\s*(?:\/\/[^\n]*\n|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/))*\s*['"]use (server|client)['"]/.test(text) &&
        /server\//.test(text));
    const missing = [...serverFiles, ...services]
      .filter(
        (file) =>
          needs(file, readFileSync(file, 'utf8')) && !readFileSync(file, 'utf8').includes("import 'server-only'"),
      )
      .map((file) => file.slice(src.length + 1));
    expect(missing).toEqual([]);
  });
});
