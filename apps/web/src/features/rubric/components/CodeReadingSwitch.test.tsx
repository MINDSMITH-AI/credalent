// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, expect, it, vi } from 'vitest';
import { CodeReadingSwitch } from './CodeReadingSwitch.tsx';

// AIV-P1-194: a person turns the reading of candidates' own code on for a job.
afterEach(cleanup);

const show = async (view: { on: boolean; pending?: boolean; failed?: boolean }) => {
  const onToggle = vi.fn();
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <CodeReadingSwitch view={{ pending: false, failed: false, ...view, onToggle }} />
    </IntlProvider>,
  );
  return onToggle;
};

it.each([
  [false, 'Turn on code reading'],
  [true, 'Turn off code reading'],
])('on: %s offers "%s", reached and pressed by keyboard', async (on, name) => {
  const onToggle = await show({ on });
  await userEvent.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name }));
  await userEvent.keyboard('{Enter}');
  expect(onToggle).toHaveBeenCalledOnce();
});

it('cannot be pressed twice while a change is in flight, and says when one failed', async () => {
  await show({ on: false, pending: true, failed: true });
  expect(screen.getByRole('button', { name: 'Turn on code reading' })).toHaveProperty('disabled', true);
  expect(screen.getByRole('alert').textContent).toContain('That did not work');
});

it.each([false, true])('on: %s passes axe, with a failed change said', async (on) => {
  await show({ on, failed: true });
  // Colour contrast needs a real browser.
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations).toEqual([]);
});
