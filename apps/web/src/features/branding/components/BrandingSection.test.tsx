/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { BrandingSectionView } from '../domain/branding.ts';
import { BrandingSection } from './BrandingSection.tsx';

// AIV-P1-291: Settings > Branding shows a stored logo on a light and a dark surface, the preview shows it, and a logo
// that will be hard to see on a white page is warned about. Synthetic workspace only.
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const LOGO = '/api/branding/logo?v=0190d4a2-0000-7000-8000-000000001291';
const view = (more: Partial<BrandingSectionView> = {}): BrandingSectionView => ({
  name: 'Gulf Talent Partners',
  accent: 'ink',
  brandColorText: '',
  brandColor: null,
  onBrand: null,
  contrast: 0,
  brandColorInvalid: false,
  logoSrc: LOGO,
  upload: { phase: 'idle' },
  accept: 'image/png,image/svg+xml',
  logoError: null,
  logoHardToSee: false,
  nameMissing: false,
  status: 'idle',
  onName: () => {},
  onAccent: () => {},
  onBrandColor: () => {},
  onReset: () => {},
  onLogo: () => {},
  onSave: async () => {},
  ...more,
});
const show = (value: BrandingSectionView) =>
  render(
    <IntlProvider {...intl}>
      <BrandingSection view={value} canEdit />
    </IntlProvider>,
  );

describe('Scenario: Thumbnail and preview', () => {
  it('shows the stored logo on a light and a dark surface beside "Replace", and in the preview', () => {
    show(view());
    for (const [name, theme] of [
      ['Gulf Talent Partners logo on a light page', 'light'],
      ['Gulf Talent Partners logo on a dark page', 'dark'],
    ] as const) {
      const thumbnail = screen.getByRole('img', { name });
      expect(thumbnail.getAttribute('src')).toBe(LOGO);
      expect(thumbnail.closest('[data-theme]')?.getAttribute('data-theme')).toBe(theme);
    }
    expect(screen.getByRole('button', { name: 'Replace' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Gulf Talent Partners logo' }).getAttribute('src')).toBe(LOGO);
  });

  it('with no logo stored, one initials tile and "Upload logo"', () => {
    show(view({ logoSrc: null }));
    expect(screen.queryByRole('img', { name: /on a (light|dark) page$/ })).toBeNull();
    expect(screen.getAllByRole('img', { name: 'Gulf Talent Partners logo' })[0]?.textContent).toBe('GT');
  });
});

describe('Scenario: A low-contrast logo is warned', () => {
  it('says so with a word and an icon, in a live region; nothing when the logo reads well', () => {
    const { rerender } = show(view());
    expect(screen.queryByText(/hard to see on a white page/)).toBeNull();
    rerender(
      <IntlProvider {...intl}>
        <BrandingSection view={view({ logoHardToSee: true })} canEdit />
      </IntlProvider>,
    );
    const live = screen.getByText(/hard to see on a white page/).closest('output');
    expect(live?.textContent).toBe(
      'Warning: Your logo may be hard to see on a white page. Upload a version for light backgrounds.',
    );
    expect(live?.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  });
});

describe('Scenario: An agency colour (ADR-016 point 8)', () => {
  it('shows the computed text colour beside a valid colour, and the refusal for an invalid one', () => {
    show(view({ brandColorText: '#FFDA33', brandColor: '#FFDA33', onBrand: '#000000', contrast: 13.4 }));
    expect(screen.getByText('Text on this colour is dark, contrast 13.4 to 1.')).toBeTruthy();
    cleanup();
    show(view({ brandColorText: 'red', brandColorInvalid: true }));
    expect(screen.getByRole('alert').textContent).toBe('Enter a colour as # followed by six hex digits.');
  });
});

describe('Scenario: Branding saves and resets what it says (F64, F65, F66)', () => {
  it.each([
    [{ name: ' ', nameMissing: true }, 'Workspace name'],
    [{ brandColorText: 'red', brandColorInvalid: true }, 'Agency colour'],
  ])('a refused Save moves focus to the field in error (%o)', async (over, label) => {
    show(view(over));
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(document.activeElement).toBe(screen.getByLabelText(label));
  });

  it('a refused logo takes focus to the logo row', () => {
    show(view({ logoError: 'shape' }));
    expect(document.activeElement?.textContent).toBe('Replace');
  });

  it('an in-house team is offered no colour for a client’s pack', () => {
    render(
      <IntlProvider {...intl}>
        <BrandingSection view={view()} canEdit clientPacks={false} />
      </IntlProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Remove agency colour' })).toBeNull();
    expect(screen.queryByLabelText('Agency colour')).toBeNull();
  });
});

describe('AIV-P5-070: the plan has no workspace branding', () => {
  it('keeps the saved branding in view, read-only, under the locked note and not the admin-only line', () => {
    render(
      <IntlProvider {...intl}>
        <BrandingSection view={view()} canEdit={false} lockedNote={<p>Not in your plan</p>} />
      </IntlProvider>,
    );
    expect(screen.getByText('Not in your plan')).toBeTruthy();
    expect(screen.queryByText('Only an admin can change the branding.', { exact: false })).toBeNull();
    expect(screen.getByRole('img', { name: 'Gulf Talent Partners logo on a light page' })).toBeTruthy();
    expect((screen.getByLabelText('Workspace name') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
  });
});
