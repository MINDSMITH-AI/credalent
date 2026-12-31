// @vitest-environment jsdom
import type { PortalView } from '@credalent/evidence';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { Portal } from './Portal.tsx';

// AIV-P1-777: the browser can fill a field before the page has its state. Synthetic cast only (personas.md).
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/features/files', () => ({ uploadDefaults: {}, uploadFile: vi.fn() }));
vi.mock('@/features/evidence-portal/services/portal.ts', () => ({}));
vi.mock('@/features/evidence-portal/services/github.ts', () => ({ startGitHubProof: vi.fn() }));
vi.mock('@/features/candidate-applications/services/answerRequest.ts', () => ({ sendAndLink: vi.fn() }));
vi.mock('@/features/candidate-applications/hooks/useLinkCodeController.ts', () => ({
  useLinkCodeController: () => ({}),
}));

const page: PortalView = {
  jobTitle: 'Senior AI Engineer',
  candidateName: 'Sara Al Qahtani',
  message: null,
  items: [{ competencyId: 'c1', claim: 'I built the evaluation set.', names: ['Evaluation'] }] as PortalView['items'],
  answers: [],
  answered: false,
  confirmLogin: false,
  questions: [],
  questionAnswers: [],
  facts: ['location'],
  login: null,
};

// SAFETY: mutation check: made `ready` always true -> this test failed
// SAFETY: mutation check: dropped `disabled={!model.ready}` from the fieldset -> this test failed
it('rewrites every field from state once loaded, and takes no typing until then, its text still readable', async () => {
  const intl = await intlConfig('en', 'Asia/Dubai');
  const app = (
    <IntlProvider {...intl}>
      <Portal token={'a'.repeat(43)} page={page} />
    </IntlProvider>
  );
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderToString(app);
  // Not `inert`, which would hide the request from a screen reader: only the controls are off.
  expect(container.querySelector('[inert]')).toBeNull();
  const fields = container.querySelector('form > fieldset') as HTMLFieldSetElement;
  expect([fields.disabled, fields.dataset['loading'], fields.querySelector('legend:first-child')]).toEqual([
    true,
    'true',
    null,
  ]);
  const note = container.querySelector('textarea') as HTMLTextAreaElement;
  const tick = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
  const location = container.querySelector('input[autocomplete="address-level2"]') as HTMLInputElement;
  note.value = 'Synthetic restored note';
  tick.checked = true;
  location.value = 'Sharjah';
  const root = await act(async () => hydrateRoot(container, app));
  expect([note.value, tick.checked, location.value]).toEqual(['', false, '']);
  expect([fields.disabled, fields.dataset['loading'], note.matches(':disabled')]).toEqual([false, undefined, false]);
  act(() => root.unmount());
  container.remove();
});
