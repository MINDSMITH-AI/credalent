import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const branding = new URL('./entra-branding/', import.meta.url);

test('the offline branding check accepts the committed assets without needing Azure CLI or a tenant', () => {
  const result = spawnSync('bash', ['apply.sh', '--check'], {
    cwd: fileURLToPath(branding),
    env: { PATH: '/usr/bin:/bin' },
    encoding: 'utf8',
  });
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
