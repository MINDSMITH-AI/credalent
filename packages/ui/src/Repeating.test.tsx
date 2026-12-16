import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Input } from './Field.tsx';
import { RepeatingGroup } from './RepeatingGroup.tsx';
import { RepeatingRows } from './RepeatingRows.tsx';

// AIV-P1-568, AIV-P1-559: the page form's repeating rows (DESIGN.md Forms), with the text from props.

function Rows({ initial }: { initial: string[] }) {
  const [values, setValues] = useState(initial);
  return (
    <RepeatingRows
      legend="Indicators"
      hint="What you see at the level."
      values={values}
      rowLabel={(n) => `Indicator ${n}`}
      removeLabel={(value) => `Remove ${value}`}
      addLabel="Add an indicator"
      error={(i) => (values[i] === '' ? 'Write the indicator or remove the row.' : undefined)}
      onChange={setValues}
      onBlur={() => undefined}
    />
  );
}

function Group({ initial }: { initial: string[] }) {
  const [values, setValues] = useState(initial);
  return (
    <RepeatingGroup
      legend="Competencies"
      hint="Each with its level."
      count={values.length}
      addLabel="Add a competency"
      removeLabel={(i) => `Remove competency ${i + 1}`}
      onAdd={() => setValues([...values, ''])}
      onRemove={(i) => setValues(values.filter((_, j) => j !== i))}
      columns="sm:grid-cols-[1fr]"
    >
      {(i) => (
        <Input
          aria-label={`Competency ${i + 1}`}
          value={values[i] ?? ''}
          onChange={(e) => setValues(values.map((v, j) => (j === i ? e.target.value : v)))}
        />
      )}
    </RepeatingGroup>
  );
}

describe('RepeatingRows', () => {
  it('names Remove by the row value, and focuses the new row when a row is added', async () => {
    render(<Rows initial={['Shows an index design']} />);
    expect(screen.getByRole('button', { name: 'Remove Shows an index design' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Add an indicator' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Indicator 2' }));
    expect(screen.getByRole('button', { name: 'Remove Indicator 2' })).toBeTruthy();
  });

  it('removing a row focuses the next one, else the previous, else Add; an error sits under its row', async () => {
    render(<Rows initial={['A', 'B', '']} />);
    const third = screen.getByRole('textbox', { name: 'Indicator 3' });
    expect(third.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Write the indicator or remove the row.').id).toBe(third.getAttribute('aria-describedby'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove A' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Indicator 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove B' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Indicator 1' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add an indicator' }));
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });
});

describe('RepeatingGroup', () => {
  it('adds a row and focuses its first field; removing the last row focuses Add', async () => {
    render(<Group initial={['One']} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a competency' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Competency 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove competency 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove competency 1' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add a competency' }));
  });
});
