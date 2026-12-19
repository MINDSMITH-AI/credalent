import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PageLayout } from './PageLayout.tsx';
import { Toolbar, ToolbarSearch } from './Toolbar.tsx';
import { ToolbarSelect } from './ToolbarSelect.tsx';

afterEach(cleanup);

function Filters() {
  const [job, setJob] = useState('');
  return (
    <PageLayout
      title="Candidates"
      description="Two people."
      agent={<p>agent</p>}
      toolbar={
        <Toolbar
          label="Filter candidates"
          end={
            <>
              <ToolbarSearch label="Search by name" />
              <ToolbarSelect
                label="Job"
                value={job}
                onValueChange={setJob}
                options={[
                  { value: '', label: 'All jobs' },
                  { value: 'j1', label: 'Senior AI Engineer' },
                ]}
              />
            </>
          }
        />
      }
    >
      <p>content</p>
    </PageLayout>
  );
}

describe('PageLayout with a Toolbar (AIV-P1-530)', () => {
  it('stacks header, assistant strip, toolbar and content, with named controls that work', async () => {
    const { container } = render(<Filters />);
    expect(screen.getByRole('heading', { level: 1, name: 'Candidates' })).toBeTruthy();
    expect(container.textContent).toMatch(/Two people\..*agent.*Job.*content/);
    expect(screen.getByRole('group', { name: 'Filter candidates' })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Search by name' })).toBeTruthy();
    const job = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Job' });
    await userEvent.selectOptions(job, 'j1');
    expect(job.value).toBe('j1');
  });
});
