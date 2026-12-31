// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { doublePresses, tap } from '@credalent/ui/testing';
import type { Library, LibraryEntry } from '@credalent/jobs';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import axe from 'axe-core';
import { libraryPages, parseLibraryQuery } from '../domain/libraryPages.ts';
import type { PolicyView, RemoveView } from '../domain/policy.ts';
import { LibraryOverview } from './LibraryOverview.tsx';

// AIV-P1-559: the library page. Keyboard and axe on the journey's main state: tests/e2e/src/workspace-library.spec.ts.
// Synthetic text only.

vi.mock('next/form', () => ({ default: (props: React.ComponentProps<'form'>) => <form {...props} /> }));

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const definition = (description: string) => ({
  description,
  levels: ['a', 'b', 'c', 'd', 'e'] as const,
  indicators: [],
  negativeIndicators: [],
  aliases: [],
  source: {
    description: 'platform',
    levels: 'platform',
    indicators: 'platform',
    negativeIndicators: 'platform',
    aliases: 'platform',
  } as const,
});
const entry = (patch: Partial<LibraryEntry>): LibraryEntry => ({
  kind: 'skill',
  packKey: '',
  key: 'vector_search',
  name: 'Vector search',
  packLabel: null,
  category: 'technical',
  origin: 'platform',
  definitionId: null,
  orphan: false,
  definition: definition('A'),
  ...patch,
});
const library: Library = {
  catalogueVersion: 4,
  revision: 3,
  policy: { askByDefault: ['repository'], neverAsk: ['proprietary_code', 'confidential_material'] },
  skills: [
    entry({}),
    entry({
      key: 'northwind_scoring',
      name: 'Northwind scoring rubric',
      category: 'method',
      origin: 'new',
      definitionId: 'd1',
    }),
  ],
  competencies: [
    entry({
      kind: 'competency',
      packKey: 'payments_fintech',
      key: 'idempotent',
      name: 'Idempotent payment APIs',
      packLabel: 'Payments',
      category: null,
    }),
  ],
  templates: [
    {
      id: 't1',
      name: 'Applied AI engineer, Senior',
      seniority: null,
      competencies: [
        { source: 'platform', packKey: 'x', key: 'y', levelNeeded: 3, weightPercent: 10, type: 'mandatory' },
      ],
      skills: [],
      updatedAt: new Date('2026-12-17T09:00:00Z'),
    },
  ],
};
const remove: RemoveView = {
  target: null,
  error: null,
  pending: false,
  onAsk: vi.fn(),
  onCancel: vi.fn(),
  onConfirm: vi.fn(),
};
const policy: PolicyView = {
  open: false,
  policy: library.policy,
  error: null,
  pending: false,
  onOpen: vi.fn(),
  onClose: vi.fn(),
  onToggle: vi.fn(),
  onSave: vi.fn(),
};
const show = (canManage: boolean, view: Partial<RemoveView> = {}, asked: Record<string, string> = {}, from = library) =>
  render(
    <IntlProvider {...intl}>
      <LibraryOverview
        library={libraryPages(from, parseLibraryQuery(asked))}
        canManage={canManage}
        remove={{ ...remove, ...view }}
        policy={policy}
      />
    </IntlProvider>,
  );

describe('Scenario: Add a private skill', () => {
  it('lists the private skill marked "Private to this workspace", beside the platform ones as Platform', () => {
    show(true);
    const own = screen.getByText('Northwind scoring rubric').closest('tr');
    expect(within(own as HTMLElement).getByText('Private to this workspace')).toBeTruthy();
    const platform = screen.getByText('Vector search').closest('tr');
    expect(within(platform as HTMLElement).getByText('Platform')).toBeTruthy();
    expect(
      screen.getByText(
        'Platform catalogue version 4. Library revision 3. A job keeps the revision it was started under.',
      ),
    ).toBeTruthy();
  });
});

describe('Scenario: Platform definitions are read-only', () => {
  it('a platform entry offers only Override and Extend, never Edit or Remove', () => {
    show(true);
    const row = screen.getByText('Vector search').closest('tr') as HTMLElement;
    expect(within(row).getByRole('link', { name: 'Override Vector search' }).getAttribute('href')).toBe(
      '/app/settings/library/definition/new?kind=skill&mode=overrides&pack=&key=vector_search',
    );
    expect(within(row).getByRole('link', { name: 'Extend Vector search' })).toBeTruthy();
    expect(within(row).queryByRole('link', { name: /^Edit/ })).toBeNull();
    expect(within(row).queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('a competency override names its pack in the link', () => {
    show(true);
    expect(screen.getByRole('link', { name: 'Override Idempotent payment APIs' }).getAttribute('href')).toContain(
      'pack=payments_fintech',
    );
  });

  it('the workspace’s own skill can be edited and removed, with a second confirmation', async () => {
    const onAsk = vi.fn();
    show(true, { onAsk });
    const row = screen.getByText('Northwind scoring rubric').closest('tr') as HTMLElement;
    expect(within(row).getByRole('link', { name: 'Edit Northwind scoring rubric' }).getAttribute('href')).toBe(
      '/app/settings/library/definition/d1',
    );
    await userEvent.click(within(row).getByRole('button', { name: 'Remove Northwind scoring rubric' }));
    expect(onAsk).toHaveBeenCalledWith({ kind: 'definition', id: 'd1', name: 'Northwind scoring rubric' });
  });

  it('asks before removing, and says why a rule refused it', () => {
    show(true, { target: { kind: 'definition', id: 'd1', name: 'Northwind scoring rubric' }, error: 'in_use' });
    expect(screen.getByRole('dialog', { name: 'Remove Northwind scoring rubric?' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(
      'A job template still uses it. Remove it from the template first.',
    );
  });
});

describe('Scenario: Roles', () => {
  it('a recruiter reads the library and sees no control that changes it', () => {
    show(false);
    expect(screen.getByText(/Only an admin can change the library/)).toBeTruthy();
    expect(screen.getByText('Applied AI engineer, Senior')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Override|Extend|Edit|Add a/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove|Edit evidence policy/ })).toBeNull();
  });
});

const rows = () =>
  within(screen.getByRole('table', { name: 'Skills' }))
    .getAllByRole('row')
    .slice(1);
const pager = () => within(screen.getByRole('navigation', { name: 'Pages of skills' }));

describe('Scenario: The library is paged and searchable (AIV-P1-788, F39)', () => {
  const many: Library = {
    ...library,
    skills: [
      ...Array.from({ length: 23 }, (_, i) => entry({ key: `skill_${i + 1}`, name: `Skill ${i + 1}` })),
      ...library.skills,
    ],
  };

  it('10 rows a page, the workspace’s own first, and a link to the next page that keeps the search', () => {
    show(true, {}, { q: 'skill' }, many);
    expect(rows()).toHaveLength(10);
    expect(screen.getByText('1–10 of 23')).toBeTruthy();
    expect(pager().getByText('Page 1 of 3')).toBeTruthy();
    expect(pager().getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe(
      '/app/settings/library?q=skill&skills=2',
    );
    cleanup();
    show(true, {}, {}, many);
    expect(rows()[0]?.textContent).toContain('Northwind scoring rubric');
  });

  it('a page past the end is the last one, and a bad one the first', () => {
    show(true, {}, { skills: '99' }, many);
    expect(rows()).toHaveLength(5);
    expect(pager().getByText('Page 3 of 3')).toBeTruthy();
    cleanup();
    show(true, {}, { skills: 'two' }, many);
    expect(pager().getByText('Page 1 of 3')).toBeTruthy();
  });

  it('a search filters every list, and says so where it finds nothing', async () => {
    show(true, {}, { q: ' VECTOR ' }, many);
    expect(rows()).toHaveLength(1);
    expect(screen.getAllByText('Nothing here matches “VECTOR”.')).toHaveLength(2);
    const field = screen.getByRole('searchbox', { name: 'Search the library' });
    expect((field as HTMLInputElement).value).toBe('VECTOR');
    // The field, then its button, by keyboard.
    field.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Search' }));
    const { violations } = await axe.run(document.body.firstElementChild as HTMLElement, {
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(violations.map((v) => v.id)).toEqual([]);
  });

  it('a skill is found by another name it has', () => {
    const named = entry({
      key: 'k8s',
      name: 'Container orchestration',
      definition: { ...definition('A'), aliases: ['Kubernetes'] },
    });
    show(true, {}, { q: 'kubernetes' }, { ...library, skills: [...library.skills, named] });
    expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining('Container orchestration')]);
  });
});

describe('The evidence policy', () => {
  it('says which kinds are asked for and that proprietary code and confidential material never are', () => {
    show(true);
    const section = screen
      .getByRole('heading', { name: 'Evidence policy', level: 2 })
      .closest('section') as HTMLElement;
    expect(within(section).getByText('Code repository')).toBeTruthy();
    expect(within(section).getByText('Proprietary code, Confidential material')).toBeTruthy();
  });
});

// AIV-P1-768: at 390 px the confirm button can sit where the button that opened the dialog was.
const confirm = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' });

// SAFETY: mutation check: `onePress` taken off "Remove" -> both cases failed
it.each(doublePresses)('a %s on a template\'s "Remove" opens the dialog and applies nothing', async (_, gesture) => {
  const onConfirm = vi.fn(async () => {});
  function Page() {
    const [target, setTarget] = useState<RemoveView['target']>(null);
    const view: RemoveView = { ...remove, target, onAsk: setTarget, onCancel: () => setTarget(null), onConfirm };
    return (
      <LibraryOverview library={libraryPages(library, parseLibraryQuery({}))} canManage remove={view} policy={policy} />
    );
  }
  render(
    <IntlProvider {...intl}>
      <Page />
    </IntlProvider>,
  );
  await gesture(screen.getByRole('button', { name: 'Remove Applied AI engineer, Senior' }), confirm);
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(onConfirm).not.toHaveBeenCalled();
  // A later, separate press.
  await tap(confirm(), 'mouse');
  expect(onConfirm).toHaveBeenCalledOnce();
});
