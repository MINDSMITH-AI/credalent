import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './PageHeader.tsx';

describe('PageHeader', () => {
  // SAFETY: mutation check: description back to text-body text-text-2 -> failed
  it('draws the description at 13 px in text-3', () => {
    render(<PageHeader title="Jobs" description="Every open role" />);
    expect(screen.getByText('Every open role').className.split(' ')).toEqual(
      expect.arrayContaining(['text-meta', 'text-text-3']),
    );
  });
});
