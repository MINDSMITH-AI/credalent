// @vitest-environment jsdom
import { factsToValues } from '@/features/job-new/domain/jobFacts.ts';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { nativeSelect } from '@credalent/ui/testing';
import type { ProtectedLine } from '@credalent/jobs';
import type { EditDetailsView } from '../domain/editDetails.ts';
import { EditJobDetails } from './EditJobDetails.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const view: EditDetailsView = {
  open: true,
  onOpenChange: vi.fn(),
  values: {
    title: 'Senior AI Engineer',
    description: 'Builds LLM features.',
    location: 'DIFC, Dubai',
    deadlineOn: '2026-11-21',
    deadlineKind: 'shortlist',
    applicationsOpenOn: '',
    applicationsCloseOn: '',
    seniorityTrack: '',
    seniorityLevel: '',
    team: '',
    workPattern: '',
    ...factsToValues(null),
  },
  onChange: vi.fn(),
  titleError: false,
  pending: false,
  failed: null,
  onSave: vi.fn(),
};

const show = (
  published: boolean,
  more: Partial<EditDetailsView> = {},
  flagged: Pick<ProtectedLine, 'line' | 'asks'>[] = [],
) =>
  render(
    <IntlProvider {...intl}>
      <EditJobDetails
        view={{ ...view, ...more }}
        jobId="0190d4a2-0000-7000-8000-000000000003"
        published={published}
        flagged={flagged}
      />
    </IntlProvider>,
  );

// AIV-P1-773 (S2 of the review): an edit to a listed job is public as soon as it is saved.
describe('A listed job whose words ask for a protected trait', () => {
  it('quotes the line under the description, and still lets her save', () => {
    const onSave = vi.fn();
    show(true, { onSave }, [{ line: 'Women only.', asks: ['gender'] }]);
    expect(
      screen.getByText('It asks for something other than the work. Consider removing it.', { exact: false }),
    ).toBeTruthy();
    expect(screen.getByText('“Women only.” asks for a gender.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('says nothing with no such line', () => {
    show(true);
    expect(screen.queryByText(/asks for/)).toBeNull();
  });
});

describe('Edit job details (AIV-P1-207)', () => {
  it('Scenario: the form says the scoring guide does not change, and links to it', () => {
    show(false);
    expect(screen.getByText(/Your scoring guide does not change\. To change what counts,/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'edit the scoring guide.' }).getAttribute('href')).toBe(
      '/app/jobs/0190d4a2-0000-7000-8000-000000000003/rubric',
    );
    expect(screen.queryByText('This job is on Credalent jobs. Candidates see the change.')).toBeNull();
    expect((screen.getByRole('textbox', { name: 'Job title' }) as HTMLInputElement).value).toBe('Senior AI Engineer');
  });

  it('Scenario: A published job says candidates will see the change', () => {
    show(true);
    expect(screen.getByText('This job is on Credalent jobs. Candidates see the change.')).toBeTruthy();
  });

  it('AIV-P3-017: sets when applications open and close; a close day before the open day says why', () => {
    show(true, {
      values: { ...view.values, applicationsOpenOn: '2026-12-14', applicationsCloseOn: '2026-12-31' },
      failed: 'daysOrder',
    });
    expect((screen.getByLabelText('Applications open') as HTMLInputElement).value).toBe('2026-12-14');
    expect((screen.getByLabelText('Applications close') as HTMLInputElement).value).toBe('2026-12-31');
    expect(screen.getByRole('alert').textContent).toBe('The closing day cannot be before the opening day.');
    const close = screen.getByLabelText('Applications close');
    expect(close.getAttribute('aria-invalid')).toBe('true');
    // The close field is described by the message saying why.
    const described = (close.getAttribute('aria-describedby') ?? '').split(' ');
    expect(described.map((id) => document.getElementById(id)?.textContent)).toContain(
      'The closing day cannot be before the opening day.',
    );
  });

  it('AIV-P1-556: changes the seniority, one track at a time; a missing level says why', () => {
    const onChange = vi.fn();
    show(false, {
      values: { ...view.values, seniorityTrack: 'management', seniorityLevel: '' },
      failed: 'seniority',
      onChange,
    });
    const level = screen.getByLabelText('Seniority');
    expect([...nativeSelect(level).querySelectorAll('option:not([disabled])')].map((o) => o.textContent)).toEqual([
      'Lead',
      'Manager',
      'Senior manager',
      'Director',
    ]);
    expect(level.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Choose a level for this track, or set the track to Not set.');
    fireEvent.change(nativeSelect(screen.getByLabelText(/Seniority track/)), { target: { value: '' } });
    expect(onChange).toHaveBeenCalledWith('seniorityTrack', '');
  });

  // SAFETY: mutation check: removed the focus from the form's submit -> this test failed
  it('AIV-P1-689: a save with no title puts the focus on the title', () => {
    show(false, { values: { ...view.values, title: ' ' } });
    // As at the foot of a scrolled dialog: the focus is elsewhere when the save is pressed.
    (screen.getAllByRole('textbox').at(-1) as HTMLElement).focus();
    fireEvent.submit(screen.getByRole('textbox', { name: 'Job title' }).closest('form') as HTMLFormElement);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Job title' }));
  });
});

// AIV-P1-775 (F8)
describe('Scenario: Work mode after creation', () => {
  it('shows the saved work mode and offers the others', () => {
    const onChange = vi.fn();
    show(false, { onChange, values: { ...view.values, workPattern: 'hybrid' } });
    const select = screen.getByRole('combobox', { name: /Work mode/ });
    expect(select.textContent).toBe('Hybrid');
    fireEvent.change(nativeSelect(select), { target: { value: 'remote' } });
    expect(onChange).toHaveBeenCalledWith('workPattern', 'remote');
  });
});
