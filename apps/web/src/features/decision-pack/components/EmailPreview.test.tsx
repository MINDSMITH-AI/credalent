// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EmailPreviewState } from '../domain/emailPreview.ts';
import { EmailPreview } from './EmailPreview.tsx';

// AIV-P1-551: the email preview inside the send and results cards. Synthetic cast only.
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const ready: EmailPreviewState = {
  status: 'ready',
  email: {
    subject: 'Shortlist ready for your decision: Senior AI Engineer',
    html: '<html><body><h1>Senior AI Engineer</h1><script>parent.x=1</script></body></html>',
    text: 'Hello Huda Client,\n\nReview the shortlist:',
  },
};
const show = (email: EmailPreviewState, to = ['huda@example.com']) =>
  render(
    <IntlProvider {...intl}>
      <EmailPreview email={email} to={to} />
    </IntlProvider>,
  );

describe('EmailPreview', () => {
  // SAFETY: mutation check: removed `sandbox=""` from the iframe -> "draws the real email isolated" failed
  it('draws the real email isolated in a sandboxed frame, with who gets it and the subject', () => {
    show(ready);
    const region = screen.getByRole('region', { name: 'The email' });
    expect(region.textContent).toContain('huda@example.com');
    expect(region.textContent).toContain('Shortlist ready for your decision: Senior AI Engineer');
    const frame = within(region).getByTitle('Email preview: Shortlist ready for your decision: Senior AI Engineer');
    // An empty sandbox: no scripts, forms, popups or same-origin access.
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toBe(ready.status === 'ready' ? ready.email.html : '');
  });

  it('switches between the desktop and mobile widths by keyboard', async () => {
    show(ready);
    const frame = screen.getByTitle(/^Email preview:/);
    expect(frame.className).toContain('w-[600px]');
    const desktop = screen.getByRole('radio', { name: 'Desktop' });
    expect(desktop).toHaveProperty('checked', true);
    desktop.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Mobile' })).toHaveProperty('checked', true);
    expect(frame.className).toContain('w-[375px]');
  });

  it('holds the plain-text version in a disclosure', async () => {
    show(ready);
    const summary = screen.getByText('Plain-text version');
    expect(summary.closest('details')?.open).toBe(false);
    await userEvent.click(summary);
    expect(summary.closest('details')?.open).toBe(true);
    expect(summary.closest('details')?.textContent).toContain('Hello Huda Client,');
  });

  it('says each recipient gets their own copy when there are several', () => {
    show(ready, ['huda@example.com', 'hassan@example.com']);
    expect(screen.getByText('Each person gets their own copy. This shows the first.')).toBeTruthy();
  });

  it('shows the loading line, and nothing where no email leaves', () => {
    const { unmount } = show({ status: 'loading' });
    expect(screen.getByRole('status').textContent).toBe('Preparing the email…');
    unmount();
    const { container } = show({ status: 'off' });
    expect(container.textContent).toBe('');
  });
});
