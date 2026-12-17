'use client';

import { Input, RepeatingGroup, RepeatingRows } from '@credalent/ui';
import { useState } from 'react';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const r = sample.repeating;

/** The page form's repeating rows: a list of one-field rows, and rows of several fields (AIV-P1-568, AIV-P1-559). */
export function RepeatingSection() {
  const [rows, setRows] = useState<string[]>([...r.values]);
  const [group, setGroup] = useState<string[]>([...r.groupValues]);
  return (
    <Section id="repeating" title={sample.sections.repeating}>
      <State title={sample.sections.repeating}>
        <RepeatingRows
          legend={r.rowsLegend}
          hint={r.rowsHint}
          values={rows}
          rowLabel={r.rowLabel}
          removeLabel={r.remove}
          addLabel={r.addRow}
          error={() => undefined}
          onChange={setRows}
          onBlur={() => undefined}
        />
        <RepeatingGroup
          legend={r.groupLegend}
          hint={r.groupHint}
          count={group.length}
          addLabel={r.addGroup}
          removeLabel={r.groupRemove}
          onAdd={() => setGroup([...group, ''])}
          onRemove={(i) => setGroup(group.filter((_, j) => j !== i))}
          columns="sm:grid-cols-[1fr]"
        >
          {(i) => (
            <Input
              aria-label={r.groupField(i)}
              value={group[i] ?? ''}
              onChange={(e) => setGroup(group.map((v, j) => (j === i ? e.target.value : v)))}
            />
          )}
        </RepeatingGroup>
      </State>
    </Section>
  );
}
