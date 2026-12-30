// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { EditorVersion } from '@credalent/jobs';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption, listedOptions } from '@credalent/ui/testing';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import {
  draftModel,
  type DraftModel,
  type EditorViewModel,
  type EntryStatus,
} from '@/features/ops/domain/catalogueEditor.ts';
import { hubCounts } from '@/features/ops/domain/masterData.ts';
import { useMasterListController } from '@/features/ops/hooks/useMasterListController.ts';
import { MasterDataHub, MasterListFrame } from '@/features/ops/components/MasterDataFrame.tsx';
import {
  CompetenciesList,
  JobTypesList,
  KitCompetenciesList,
  PacksList,
} from '@/features/ops/components/MasterDataLists.tsx';

// AIV-P1-683: the master data hub and its lists in the shared list layout (search, status, pages, Edit and the ⋯ menu).
// Synthetic catalogue text only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const v1: EditorVersion = {
  ...CATALOGUE_V1,
  packs: CATALOGUE_V1.packs.map((p) => ({
    ...p,
    competencies: p.competencies.map((c, position) => ({ ...c, position })),
    hints: p.hints.map((h, i) => ({ ...h, position: p.hints.slice(0, i).filter((o) => o.region === h.region).length })),
  })),
};
const payments = v1.packs[0] as EditorVersion['packs'][number];
const draft = {
  ...v1,
  version: 2,
  status: 'draft' as const,
  revision: 5,
  revisedBy: null,
  revisedAt: new Date('2026-11-21T08:00:00Z'),
  jobTypes: v1.jobTypes.map((t) => ({
    ...t,
    state: t.key === 'technical_writing_support' ? ('archived' as const) : ('published' as const),
  })),
  packs: [
    {
      ...payments,
      competencies: payments.competencies.map((c, i) => ({
        ...c,
        state: i === 0 ? ('archived' as const) : ('published' as const),
      })),
    },
    ...v1.packs.slice(1),
  ],
};
const model = draftModel({ published: v1, draft }) as DraftModel;

const viewModel = (): EditorViewModel => ({
  draft: model,
  stateForm: null,
  error: null,
  pending: false,
  onChangeState: vi.fn(),
  onStateChange: vi.fn(),
  onSave: vi.fn(async () => {}),
  onClose: vi.fn(),
  onReload: vi.fn(),
  copiedKey: null,
  onCopyKey: vi.fn(),
});

const rowOf = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) });
/** Opens a row's ⋯ menu. */
const more = (name: string) => userEvent.click(screen.getByRole('button', { name: `More actions for ${name}` }));

function JobTypes({ view, from = model }: { view: EditorViewModel; from?: DraftModel }) {
  const list = useMasterListController(from.jobTypeEntries, (r) => `${r.label} ${r.key}`);
  return <JobTypesList draft={from} view={view} list={list} />;
}

// AIV-P2-201: a role that may only read master data is offered nothing whose page or action answers 403.
describe('a role that may only read', () => {
  it('a row has no Edit and no Change state, only Copy key; the hub has no import link', async () => {
    show(<JobTypes view={{ ...viewModel(), readOnly: true }} />);
    expect(screen.queryByRole('link', { name: /^Edit / })).toBeNull();
    await userEvent.click(screen.getAllByRole('button', { name: /^More actions for / })[0] as HTMLElement);
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Copy key']);
    cleanup();
    show(<MasterDataHub counts={hubCounts(model, 1)} pendingSkills={0} readOnly />);
    expect(screen.queryByRole('link', { name: 'Import and export' })).toBeNull();
    cleanup();
    show(<MasterDataHub counts={hubCounts(model, 1)} pendingSkills={0} />);
    expect(screen.getByRole('link', { name: 'Import and export' })).toBeTruthy();
  });
});

describe('the hub', () => {
  // AIV-P1-770: for an Owner outside the pilot (MasterDataScreen gives the counts); no Regions beside Countries.
  it('has a card for the feature master and for the countries only when it is given their counts', () => {
    show(<MasterDataHub counts={{ ...hubCounts(model, 1), features: 24, countries: 1 }} pendingSkills={0} />);
    expect(screen.getByRole('link', { name: 'Feature master' }).getAttribute('href')).toBe('/ops/billing/features');
    expect(screen.getByRole('link', { name: 'Countries and VAT' }).getAttribute('href')).toBe('/ops/billing/countries');
    expect(screen.getByText('24 entries')).toBeTruthy();
    expect(screen.queryByText('Regions')).toBeNull();
    cleanup();
    show(<MasterDataHub counts={hubCounts(model, 1)} pendingSkills={0} />);
    expect(screen.queryByRole('link', { name: /Feature master|Countries/ })).toBeNull();
  });

  it('shows one card per list, each a link named by its title, with its count', () => {
    show(<MasterDataHub counts={hubCounts(model, 1)} pendingSkills={3} />);
    // AIV-P1-764: the hub opens from the menu, so it has no breadcrumb; a card is its title and count, no line under.
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    const cards = within(screen.getAllByRole('list')[0] as HTMLElement).getAllByRole('listitem');
    expect(cards).toHaveLength(5);
    expect(screen.queryByText('The job types recruiters choose when they add a job.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Job types' }).getAttribute('href')).toBe('/ops/master-data/job-types');
    expect(screen.getByRole('link', { name: 'Competencies' }).getAttribute('href')).toBe(
      '/ops/master-data/competencies',
    );
    // Archived entries are left out of a count.
    expect(within(cards[0] as HTMLElement).getByText('9 entries')).toBeTruthy();
    expect(within(cards[3] as HTMLElement).getByText(/^8 kits · \d+ competencies$/)).toBeTruthy();
    expect(within(cards[4] as HTMLElement).getByText('1 entry')).toBeTruthy();
    expect(within(cards[2] as HTMLElement).getByText('3 to review')).toBeTruthy();
  });
});

// AIV-P1-763: a list's header is its title and its links; a kit keeps its own status.
describe("a list's header", () => {
  it('Skills: the H1, no line under it, "Review proposed (33)" and "Version history"', () => {
    show(
      <MasterListFrame list="skills" pendingSkills={33} readOnly={false}>
        <p>Rows</p>
      </MasterListFrame>,
    );
    const title = screen.getByRole('heading', { level: 1, name: 'Skills' });
    expect(title.nextElementSibling).toBeNull();
    // AIV-P1-764: the breadcrumb starts at the menu's section, not at "Operations".
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(crumbs.textContent).not.toContain('Operations');
    expect(within(crumbs).getByRole('link', { name: 'Master data' }).getAttribute('href')).toBe('/ops/master-data');
    expect(screen.queryByText('Manage the platform skill catalogue.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Review proposed (33)' }).getAttribute('href')).toBe(
      '/ops/master-data/skills/review',
    );
    expect(screen.getByRole('link', { name: 'Version history' }).getAttribute('href')).toBe(
      '/ops/master-data/versions',
    );
  });

  it('a kit keeps its status under its name', () => {
    const pack = model.packs[0] as DraftModel['packs'][number];
    show(
      <MasterListFrame list="kit" pack={pack} pendingSkills={0} readOnly>
        <p>Rows</p>
      </MasterListFrame>,
    );
    const title = screen.getByRole('heading', { level: 1, name: pack.label });
    expect(title.nextElementSibling?.textContent).toMatch(/Live|Draft|Archived|Inactive/);
  });
});

describe('a list (AIV-P1-683)', () => {
  it('shows up to ten rows and says which; one page needs no page buttons', () => {
    show(<JobTypes view={viewModel()} />);
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(10);
    expect(screen.getByText('1–10 of 10')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('pages a longer list, the current page marked', async () => {
    const many = {
      ...model,
      // 10 a page, as every list (AIV-P1-760).
      jobTypeEntries: Array.from({ length: 23 }, (_, i) => ({
        ...(model.jobTypeEntries[0] as DraftModel['jobTypeEntries'][number]),
        key: `type_${i + 1}`,
        label: `Type ${i + 1}`,
      })),
    };
    show(<JobTypes view={viewModel()} from={many} />);
    const pages = screen.getByRole('navigation', { name: 'Pages' });
    expect(within(pages).getByText('Page 1 of 3')).toBeTruthy();
    expect(within(pages).getByRole('button', { name: 'Previous page' }).hasAttribute('disabled')).toBe(true);
    await userEvent.click(within(pages).getByRole('button', { name: 'Next page' }));
    await userEvent.click(within(pages).getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('21–23 of 23')).toBeTruthy();
    expect(within(pages).getByRole('button', { name: 'Next page' }).hasAttribute('disabled')).toBe(true);
    // A new search starts again at page 1.
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search job types…' }), 'Type 1');
    // Type 1 and Type 10 to 19: the search covers the whole list, then pages it.
    expect(screen.getByText('1–10 of 11')).toBeTruthy();
  });

  it('filters by status, and says when nothing matches', async () => {
    show(<JobTypes view={viewModel()} />);
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Status' }), 'archived');
    expect(
      screen
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent),
    ).toEqual([expect.stringContaining('Technical writing and support')]);
    // Inactive is deprecated or archived (the ticket's Gherkin): the archived one here.
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Status' }), 'inactive');
    expect(await listedOptions(userEvent, screen.getByRole('combobox', { name: 'Status' }))).toContain(
      'Inactive (deprecated or archived)',
    );
    expect(rowOf('Technical writing and support')).toBeTruthy();
    expect(screen.queryByRole('row', { name: /^Sales/ })).toBeNull();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search job types…' }), 'nothing like this');
    expect(screen.getByText('No job types match.')).toBeTruthy();
  });

  it('an empty list says there is nothing yet, not that nothing matches', () => {
    show(<JobTypes view={viewModel()} from={{ ...model, jobTypeEntries: [] }} />);
    expect(screen.getByText('No job types yet.')).toBeTruthy();
  });

  it('a row has Edit (its page) and a ⋯ menu with Change state and Copy key; an archived row has only Restore', async () => {
    const view = viewModel();
    show(<JobTypes view={view} />);
    expect(screen.getByRole('link', { name: 'Edit Sales' }).getAttribute('href')).toBe(
      '/ops/master-data/job-types/sales/edit',
    );
    await more('Sales');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Change state…' }));
    expect(view.onChangeState).toHaveBeenCalledWith({ entry: 'jobType', jobTypeKey: 'sales' }, 'Sales', 'live');
    await more('Software engineering');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Copy key' }));
    expect(view.onCopyKey).toHaveBeenCalledWith('software_engineering');
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Status' }), 'archived');
    const archived = rowOf('Technical writing and support');
    expect(within(archived).getByText('Archived')).toBeTruthy();
    expect(within(archived).queryAllByRole('link')).toEqual([]);
    const restore = within(archived).getByRole('button', { name: 'Restore Technical writing and support' });
    expect(within(archived).getAllByRole('button')).toEqual([restore]);
    expect(restore.textContent).toBe('Restore');
    restore.focus();
    await userEvent.keyboard('{Enter}');
    expect(view.onChangeState).toHaveBeenLastCalledWith(
      { entry: 'jobType', jobTypeKey: 'technical_writing_support' },
      'Technical writing and support',
      'archived',
    );
  });

  it('a role that may only read is offered no Restore', async () => {
    show(<JobTypes view={{ ...viewModel(), readOnly: true }} />);
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Status' }), 'archived');
    expect(screen.queryByRole('button', { name: /^Restore / })).toBeNull();
  });

  it('Retire is a state change: there is no Retire or Delete action', () => {
    show(<JobTypes view={viewModel()} />);
    expect(screen.queryByRole('button', { name: /Retire|Delete|Remove/ })).toBeNull();
  });
});

function Packs({ view }: { view: EditorViewModel }) {
  return <PacksList view={view} list={useMasterListController(model.packs, (r) => r.label)} />;
}
function Kit({ view, pack = model.packs[0] }: { view: EditorViewModel; pack?: DraftModel['packs'][number] }) {
  if (!pack) throw new Error('no pack');
  return (
    <KitCompetenciesList pack={pack} view={view} list={useMasterListController(pack.competencies, (r) => r.name)} />
  );
}

// AIV-P1-765: a closed row is one line, so a family never wraps.
describe('the job types list', () => {
  it('keeps a family on one line', () => {
    show(<JobTypes view={viewModel()} />);
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    const row = screen.getAllByRole('row')[1] as HTMLElement;
    const cell = row.children[headers.findIndex((h) => h?.includes('Family'))] as HTMLElement;
    expect(cell.className).toContain('whitespace-nowrap');
  });

  it('cuts a long key with the whole key in its tooltip, so the row menu stays in the panel', () => {
    show(<JobTypes view={viewModel()} />);
    const [first] = model.jobTypeEntries;
    expect(screen.getByTitle(first?.key ?? '').className).toContain('md:truncate');
  });
});

describe('industry kits', () => {
  it('a kit opens its own page and is edited on another', () => {
    show(<Packs view={viewModel()} />);
    expect(screen.getByRole('link', { name: 'Telecom' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs/telecom',
    );
    expect(screen.getByRole('link', { name: 'Edit Telecom' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs/telecom/edit',
    );
  });

  it("a kit's competencies: level needed, how many job types, Edit; an archived one keeps only Restore", async () => {
    const view = viewModel();
    show(<Kit view={view} />);
    const first = model.packs[0]?.competencies[1];
    if (!first) throw new Error('no competency');
    const row = rowOf(first.name);
    expect(row.textContent).toContain(`${first.appliesTo.length} job type`);
    expect(screen.getByRole('link', { name: `Edit ${first.name}` }).getAttribute('href')).toBe(
      `/ops/master-data/industry-packs/${model.packs[0]?.key}/competencies/1/edit`,
    );
    await more(first.name);
    // A kit's competency has no key to copy.
    expect(screen.queryByRole('menuitem', { name: 'Copy key' })).toBeNull();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Change state…' }));
    expect(view.onChangeState).toHaveBeenCalledWith(
      { entry: 'competency', packKey: model.packs[0]?.key, position: 1 },
      first.name,
      'live',
    );
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Status' }), 'archived');
    const gone = model.packs[0]?.competencies[0]?.name ?? '';
    expect(
      within(rowOf(gone))
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([`Restore ${gone}`]);
  });

  it("an archived kit's competencies cannot be changed, and an archived one still offers Restore", () => {
    const pack = model.packs[0] as DraftModel['packs'][number];
    show(<Kit view={viewModel()} pack={{ ...pack, status: 'archived' }} />);
    expect(screen.queryByRole('link', { name: /^Edit / })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Restore / })).toHaveLength(1);
  });
});

const competency = (key: string, name: string, status: EntryStatus) => ({
  key,
  name,
  meaning: 'm',
  evidence: 'e',
  levels: { 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e' },
  indicators: [],
  negativeIndicators: [],
  status,
  jobTypes: [{ key: 'software_engineering', label: 'Software engineering' }],
  skills: [],
});

describe('competencies', () => {
  it('a platform competency shows the job types and skills that use it', async () => {
    const rows = [competency('threat_modelling', 'Threat modelling', 'live')];
    function Competencies({ view }: { view: EditorViewModel }) {
      return <CompetenciesList view={view} list={useMasterListController(rows, (r) => r.name)} />;
    }
    const view = viewModel();
    show(<Competencies view={view} />);
    expect(rowOf('Threat modelling').textContent).toContain('1 job type');
    expect(screen.getByRole('link', { name: 'Edit Threat modelling' }).getAttribute('href')).toBe(
      '/ops/master-data/competencies/threat_modelling/edit',
    );
    await more('Threat modelling');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Change state…' }));
    expect(view.onChangeState).toHaveBeenCalledWith(
      { entry: 'platformCompetency', competency: 'threat_modelling' },
      'Threat modelling',
      'live',
    );
  });
});

// AIV-P1-760: only a page that is one table holds itself in place (DataTable `fill`); a page with anything under its
// table scrolls as a whole, or the table would be squeezed to nothing.
describe('which lists hold the page in place', () => {
  it('Job types is one table, so it does', () => {
    show(<JobTypes view={viewModel()} />);
    expect(document.querySelectorAll('[data-fill]')).toHaveLength(1);
    expect(screen.getAllByRole('table')).toHaveLength(1);
  });
});
