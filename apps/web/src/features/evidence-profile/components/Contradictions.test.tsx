// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ContradictionPair, ContradictionView } from '../domain/contradictions.ts';
import type { EvidenceCard } from '../domain/evidenceCards.ts';
import { EvidenceCards } from './EvidenceCards.tsx';

// AIV-P2-063: a flagged contradiction on the card and its "Resolve". Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const ID = '0190d4a2-0000-7000-8000-0000000c0001';
const side = (itemId: string, excerpt: string, label: string) => ({
  itemId,
  excerpt,
  strength: 'medium' as const,
  provenance: 'contradictory' as const,
  sources: [{ key: itemId, kind: 'link' as const, text: label, url: `https://${itemId}.credalent.example/` }],
  stands: false,
});
const pair: ContradictionPair = {
  comparisonId: ID,
  resolved: null,
  effect: 'neither',
  sides: [side('cv', 'Designed the public API', 'CV, page 1'), side('repo', 'One commit to the API', 'api-gateway')],
};
const card = (over: Partial<ContradictionPair> = {}): EvidenceCard => ({
  competencyId: 'api',
  name: 'API design',
  weightPercent: 100,
  lead: null,
  items: [],
  sources: [],
  claimOnly: false,
  limits: [],
  claims: false,
  pairs: [{ ...pair, ...over }],
});

const TITLE = 'Contradiction flagged: needs a person’s check';

/** The view as the controller hook builds it (useContradictionController.test.ts). */
function Live({ onConfirm }: { onConfirm: (id: string | null, form: ContradictionView['form']) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState({ standing: '', note: '', limit: '' });
  const view: ContradictionView = {
    openId,
    onOpenChange: (id, open) => setOpenId(open ? id : null),
    form,
    onChange: setForm,
    ready: Boolean(form.standing && form.note && form.limit),
    pending: false,
    failed: false,
    onConfirm: () => onConfirm(openId, form),
  };
  return <EvidenceCards cards={[card()]} notes={[]} contradictions={view} />;
}
const draw = (element: React.ReactNode) => render(<IntlProvider {...intl}>{element}</IntlProvider>);

describe('EvidenceCards: a flagged contradiction (AIV-P2-063)', () => {
  it('shows both sources, their links and the effect on the score, without opening anything', async () => {
    const { container } = draw(<EvidenceCards cards={[card()]} notes={[]} />);
    const row = within(screen.getByRole('article', { name: 'API design' }));
    expect(row.getByText(TITLE)).toBeTruthy();
    expect(row.getByText('Neither source counts towards the score until someone checks.')).toBeTruthy();
    expect(row.getByText('Designed the public API')).toBeTruthy();
    expect(row.getByText('One commit to the API')).toBeTruthy();
    expect(row.getAllByRole('link')).toHaveLength(2);
    expect(row.queryByText('No evidence is cited for this competency yet.')).toBeNull();
    // No "Resolve" for a member who may not.
    expect(row.queryByRole('button', { name: 'Resolve contradiction' })).toBeNull();
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
  });

  it('says which source stands once a person has resolved it', () => {
    const [first, second] = pair.sides;
    draw(<EvidenceCards cards={[card({ resolved: 'one', sides: [{ ...first, stands: true }, second] })]} notes={[]} />);
    expect(screen.getByText('Contradiction checked by a person')).toBeTruthy();
    expect(screen.getByText('This source stands')).toBeTruthy();
    expect(screen.getByText('Set aside: counts nowhere')).toBeTruthy();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('by keyboard: choose what stands, give a reason and the limit, confirm; focus returns on Escape', async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    draw(<Live onConfirm={onConfirm} />);
    const opener = screen.getByRole('button', { name: 'Resolve contradiction' });
    opener.focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(opener));

    await user.keyboard('{Enter}');
    const dialog = within(screen.getByRole('dialog', { name: 'Resolve the contradiction' }));
    const confirm = dialog.getByRole('button', { name: 'Confirm' });
    expect((await axe.run(screen.getByRole('dialog'))).violations).toEqual([]);
    await user.click(dialog.getByRole('radio', { name: 'Source B: api-gateway' }));
    await user.type(dialog.getByRole('textbox', { name: 'What this evidence still does not show' }), 'Not the design.');
    expect(confirm).toHaveProperty('disabled', true);
    await user.type(dialog.getByRole('textbox', { name: 'Reason' }), 'The history shows it.');
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith(ID, {
      standing: 'repo',
      note: 'The history shows it.',
      limit: 'Not the design.',
    });
  });
});

it('a contradiction and a code reading share one card: the flag stays above the fold, the reading opens with it', async () => {
  const reading = {
    sourceId: 's1',
    repository: 'checkout-e2e',
    state: 'read' as const,
    level: 3,
    anchor: null,
    standing: { strength: 'medium' as const, provenance: 'submitted' as const },
    findings: [
      {
        key: 'f1',
        observation: 'Waits a fixed time.',
        file: 'checkout.spec.ts',
        startLine: 41,
        endLine: 44,
        href: 'https://github.com/hessa-demo/checkout-e2e/blob/a1b2c3d4/tests/checkout.spec.ts#L41-L44',
        excerpt: 'await page.waitForTimeout(3000);',
      },
    ],
    filesRead: 1,
    filesEligible: 1,
    commit: 'a1b2c3d',
    limit: 'Does not show whether the tests pass.',
  };
  render(
    <IntlProvider {...intl}>
      <EvidenceCards cards={[card()]} notes={[]} readings={{ api: [reading] }} />
    </IntlProvider>,
  );
  const row = within(screen.getByRole('article', { name: 'API design' }));
  expect(row.getByText(TITLE)).toBeTruthy();
  await userEvent.click(row.getByRole('button', { name: 'Show the evidence for API design' }));
  expect(row.getByText(TITLE)).toBeTruthy();
  expect(row.getByText('Level 3 of 5')).toBeTruthy();
  expect(row.getByRole('link', { name: /checkout\.spec\.ts, lines 41–44/ })).toBeTruthy();
  const results = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(results.violations).toEqual([]);
});
