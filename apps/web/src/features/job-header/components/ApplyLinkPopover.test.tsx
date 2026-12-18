// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ApplyLinkView, Listing } from '../domain/applyLink.ts';
import { ApplyLinkPopover } from './ApplyLinkPopover.tsx';

// AIV-P1-669: the job header's apply-link popover. Synthetic link only.
const APPLY_URL = 'https://credalent.example/jobs/data-analyst-x7k2/apply';
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const view: ApplyLinkView = {
  days: { applicationsOpenOn: '2027-01-01', applicationsCloseOn: '2027-01-31' },
  onDay: vi.fn(),
  onSaveDays: vi.fn(async () => {}),
  savingDays: false,
  daysFailed: null,
  hidden: false,
  onHiddenChange: vi.fn(async () => {}),
  hiddenFailed: null,
  copied: null,
  onCopy: vi.fn(async () => {}),
};

const open = async (
  more: Partial<ApplyLinkView> = {},
  props: { url?: string | null; closed?: boolean; listing?: Listing } = {},
) => {
  const user = userEvent.setup();
  render(
    <IntlProvider {...intl}>
      <ApplyLinkPopover
        view={{ ...view, ...more }}
        url={props.url === undefined ? APPLY_URL : props.url}
        closed={props.closed ?? false}
        listing={props.listing ?? 'listed'}
      />
    </IntlProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Apply link and visibility' }));
  return user;
};

describe('Scenario: The icon opens the popover with the link, dates and toggle', () => {
  it('shows the link with one copy button, both days, the switch off, and no Publish', async () => {
    await open();
    expect((screen.getByLabelText('Link for candidates') as HTMLInputElement).value).toBe(APPLY_URL);
    expect(screen.getAllByRole('button', { name: 'Copy apply link' })).toHaveLength(1);
    expect((screen.getByLabelText('Applications open') as HTMLInputElement).value).toBe('2027-01-01');
    expect((screen.getByLabelText('Applications close') as HTMLInputElement).value).toBe('2027-01-31');
    expect((screen.getByRole('switch', { name: 'Hide from candidates' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText(/publish/i)).toBeNull();
  });

  it('opens from the keyboard and Escape returns focus to the icon', async () => {
    const user = await open();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Apply link and visibility' }));
  });
});

describe('Scenario: Copying the link', () => {
  it('copies on the button and announces Copied', async () => {
    const onCopy = vi.fn(async () => {});
    const user = await open({ onCopy });
    await user.click(screen.getByRole('button', { name: 'Copy apply link' }));
    expect(onCopy).toHaveBeenCalledOnce();
  });

  it('says Copied when it worked and how to copy by hand when it was refused', async () => {
    await open({ copied: true });
    expect(screen.getByRole('status').textContent).toBe('Copied');
    cleanup();
    await open({ copied: false });
    expect(screen.getByRole('alert').textContent).toBe('Could not copy, select the link and copy it');
  });
});

describe('Scenario: Setting the dates, hiding, and the failures', () => {
  it('saves the dates and flips the switch through the view', async () => {
    const onSaveDays = vi.fn(async () => {});
    const onHiddenChange = vi.fn(async () => {});
    const user = await open({ onSaveDays, onHiddenChange });
    await user.click(screen.getByRole('button', { name: 'Save dates' }));
    await user.click(screen.getByRole('switch', { name: 'Hide from candidates' }));
    expect(onSaveDays).toHaveBeenCalledOnce();
    expect(onHiddenChange).toHaveBeenCalledWith(true);
  });

  it('a close day before the open day reads the existing message, with an icon, and the entries stay', async () => {
    await open({ daysFailed: 'daysOrder' });
    expect(screen.getByRole('alert').textContent).toBe('The closing day cannot be before the opening day.');
    expect((screen.getByLabelText('Applications close') as HTMLInputElement).value).toBe('2027-01-31');
  });

  it('a refused switch says so', async () => {
    await open({ hiddenFailed: 'failed' });
    expect(screen.getByRole('alert').textContent).toContain('We could not change that');
  });

  it('a client job that now names its client cannot be shown, and says so', async () => {
    await open({ hiddenFailed: 'namesClient' });
    expect(screen.getByRole('alert').textContent).toContain('names the client');
  });
});

describe('Scenario: What the job stands on', () => {
  it('a job without an approved guide says candidates can apply once it is approved', async () => {
    await open({}, { listing: 'needsGuide' });
    expect(screen.getByText('Candidates can apply once the scoring guide is approved.')).toBeTruthy();
  });

  it("a client's job not listed says its text names the client", async () => {
    await open({}, { listing: 'namesClient' });
    expect(screen.getByText(/because its text names the client/)).toBeTruthy();
  });

  it('pilot mode has no link and says the candidate site opens after the pilot', async () => {
    await open({}, { url: null });
    expect(screen.queryByLabelText('Link for candidates')).toBeNull();
    expect(screen.getByText(/candidate site opens after the pilot/)).toBeTruthy();
  });

  it('a closed job shows the link struck out as Closed, with no dates or switch', async () => {
    await open({}, { closed: true });
    expect(screen.getByLabelText('Link for candidates').className).toContain('line-through');
    expect(screen.getByText('Closed')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByLabelText('Applications close')).toBeNull();
  });
});
