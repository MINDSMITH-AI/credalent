import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ACCENT } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCopyableTexts, getNotifications } from './notifications';

// AIV-P1-165 Scenario Outline: Send actions are off the pilot path. Every email the web app queues (the scoring guide’s
// approval request and decision, on Job saved, the scoring guide page and a hiring-owner change, and the Members invitation)
// comes from getNotifications, so where OUTBOUND is off none reaches the notifications outbox.

let outbound: 'on' | 'off' = 'off';
// The config the module was built with, kept here: the module is built once and kept.
type Config = { branding: (ctx: object) => Promise<unknown>; timeZone: (ctx: object) => Promise<string> };
const built = vi.hoisted(() => ({ config: undefined as Config | undefined }));
const timeZoneAsSystem = vi.hoisted(() => vi.fn(async () => 'Europe/London'));
vi.mock('@credalent/workspaces/composition', () => ({ timeZoneAsSystem }));
const createNotifications = vi.hoisted(() =>
  vi.fn((config: Config) => {
    built.config = config;
    return { queueEmail: () => undefined, renderText: () => undefined, deleteUrl: () => undefined };
  }),
);
// The plan has every feature here; the guards have their own tests (server/features.test.ts).
vi.mock('./features', () => ({
  featureLock: async () => null,
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: (...args: unknown[]) => hasBranding(...args),
}));
const hasBranding = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => true));
vi.mock('./env', () => ({
  env: () => ({
    APP_ENV: 'dev',
    OUTBOUND: outbound,
    NOTIFICATIONS_ENCRYPTION_KEY: 'key',
    AUTH_URL: 'https://app.credalent.example',
  }),
}));
vi.mock('@credalent/notifications/composition', () => ({ createNotifications }));
vi.mock('./auth', () => ({}));
const LOGO = '0190d4a2-0000-7000-8000-000000002078';
let logoFile: unknown;
const reader = vi.fn(async () => logoFile);
vi.mock('./workspace', () => ({
  getWorkspaces: () => ({
    getBranding: async () => ({ name: 'Gulf Talent Partners', accent: 'teal', logoFileId: LOGO }),
  }),
}));
vi.mock('./files', () => ({ getCleanFileReader: () => reader }));

const src = join(import.meta.dirname, '..');
// The app’s own code, not its tests.
const sources = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /(?<!\.test)\.tsx?$/.test(f));

describe('Where sending is off, the web app queues no email', () => {
  beforeEach(() => {
    outbound = 'off';
  });

  // SAFETY: mutation check: removed `!outboundOn() ||` from getNotifications -> this test failed (the module was built)
  it('with the email key and public origin set, OUTBOUND off gives no notifications module', () => {
    expect(getNotifications()).toBeNull();
    expect(createNotifications).not.toHaveBeenCalled();
  });

  it('OUTBOUND on gives it, with the public origin', () => {
    outbound = 'on';
    expect(getNotifications()).toMatchObject({ origin: 'https://app.credalent.example' });
  });

  // AIV-P1-307: where sending is off the invitation’s text is copied, never queued.
  // SAFETY: mutation check: returned the whole module from getCopyableTexts -> this test failed (queueEmail was there)
  it('OUTBOUND off gives only the text renderer and the delete-link signer, and on gives none', () => {
    const copy = getCopyableTexts();
    expect(copy && Object.keys(copy).toSorted()).toEqual(['deleteUrl', 'origin', 'renderText']);
    expect(copy).toMatchObject({ origin: 'https://app.credalent.example' });
    outbound = 'on';
    expect(getCopyableTexts()).toBeNull();
  });

  // SAFETY: mutation check: called createNotifications in rubricEmails.ts -> this test failed
  it('no other file builds the notifications module, so nothing queues around the switch', () => {
    const builders = sources.filter((f) => readFileSync(join(src, f), 'utf8').includes('createNotifications('));
    expect(builders).toEqual(['server/notifications.ts']);
  });
});

// AIV-P2-078: the branding an email is rendered with, read in the queueing workspace’s transaction.
const branding = (tx: object = {}, workspaceId = 'w1') => {
  outbound = 'on';
  getNotifications();
  return built.config?.branding({ tx, workspaceId });
};
const GTP = { name: 'Gulf Talent Partners', accent: 'teal' };

// AIV-P1-449
it('wires the sending workspace’s own time zone into every email', async () => {
  outbound = 'on';
  getNotifications();
  const tx = {};
  expect(await built.config?.timeZone({ tx, workspaceId: 'w1' })).toBe('Europe/London');
  expect(timeZoneAsSystem).toHaveBeenCalledWith(tx, 'w1');
});

describe('The email branding the app wires into the notifications module', () => {
  // SAFETY: mutation check: dropped the image/png check -> this test failed (the SVG logo’s id was passed)
  it('passes a clean PNG logo, and leaves out an SVG (mail clients do not draw it) or a file of another purpose', async () => {
    const tx = {};
    logoFile = { purpose: 'workspace_logo', contentType: 'image/png', data: Buffer.from('PNG') };
    expect(await branding(tx)).toEqual({ ...GTP, logoFileId: LOGO });
    expect(reader).toHaveBeenLastCalledWith(tx, 'w1', LOGO);
    logoFile = { purpose: 'workspace_logo', contentType: 'image/svg+xml', data: Buffer.from('<svg/>') };
    expect(await branding()).toEqual({ ...GTP, logoFileId: null });
    logoFile = { purpose: 'cv', contentType: 'image/png', data: Buffer.from('PNG') };
    expect(await branding()).toEqual({ ...GTP, logoFileId: null });
    logoFile = 'pending';
    expect(await branding()).toEqual({ ...GTP, logoFileId: null });
  });

  // SAFETY: mutation check: passed the saved branding whatever the plan -> this test failed
  it('without brand.workspace the email has the default look: the name, no saved accent, colour or logo (AIV-P5-070)', async () => {
    hasBranding.mockResolvedValueOnce(false);
    const sent = await branding();
    expect(sent).toEqual({ name: 'Gulf Talent Partners', accent: DEFAULT_ACCENT, brandColor: null, logoFileId: null });
    expect(hasBranding).toHaveBeenLastCalledWith('w1', 'brand.workspace');
  });

  // SAFETY: mutation check: removed the .catch on the logo read -> this test failed (the read’s error reached the action)
  it('a logo storage cannot give back shows the initials: the hiring action never fails over it', async () => {
    reader.mockRejectedValueOnce(new Error('blob storage throttled'));
    expect(await branding()).toEqual({ ...GTP, logoFileId: null });
  });

  it('reads the logo once per transaction, however many emails a bulk send queues in it', async () => {
    const tx = {};
    logoFile = { purpose: 'workspace_logo', contentType: 'image/png', data: Buffer.from('PNG') };
    reader.mockClear();
    await branding(tx);
    await branding(tx);
    expect(reader).toHaveBeenCalledOnce();
    // Another workspace’s id in the same transaction is never answered from the cache: it reads again.
    // SAFETY: mutation check: answered any workspace id from the transaction’s cache -> this test failed (no read for w2)
    await branding(tx, 'w2');
    expect(reader).toHaveBeenLastCalledWith(tx, 'w2', LOGO);
  });
});
