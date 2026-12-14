import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const branding = new URL('./entra-branding/', import.meta.url);

const check = (cwd) =>
  spawnSync('bash', ['apply.sh', '--check'], {
    cwd,
    env: { PATH: '/usr/bin:/bin' },
    encoding: 'utf8',
  });
test('the offline branding check accepts the committed assets without needing Azure CLI or a tenant', () => {
  const result = check(fileURLToPath(branding));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No tenant contacted/);
});

test('the hosted panel uses a full HD background and no remote font or image requests in the stylesheet', () => {
  const png = readFileSync(new URL('assets/background.png', branding));
  assert.equal(png.readUInt32BE(16), 1920);
  assert.equal(png.readUInt32BE(20), 1080);
  const css = readFileSync(new URL('branding.css', branding), 'utf8');
  assert.doesNotMatch(css, /@import|url\s*\(/i);
});

// SAFETY: mutation check: omitted the favicon from validation -> the missing-file test failed.
test('a missing or empty favicon stops the branding check before upload', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'credalent-branding-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(branding, dir, { recursive: true });
  const icon = join(dir, 'assets/favicon.png');
  unlinkSync(icon);
  for (const state of ['missing', 'empty']) {
    if (state === 'empty') writeFileSync(icon, '');
    const result = check(dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /favicon\.png/);
  }
});
