// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { JobsHeader } from './JobsHeader.tsx';

afterEach(cleanup);

describe('AIV-P1-711 Scenario: Empty, loading and error states', () => {
  it('offers "Add a job" to who may add one, and to nobody else', () => {
    render(<JobsHeader title="Jobs" intro="Your jobs" add="Add a job" />);
    expect(screen.getByRole('link', { name: 'Add a job' }).getAttribute('href')).toBe('/app/jobs/new');
    cleanup();
    render(<JobsHeader title="Jobs" intro="Your jobs" add={null} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
