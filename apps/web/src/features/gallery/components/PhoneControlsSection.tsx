'use client';

import { ActionsMenu, Button, FilterTabs } from '@credalent/ui';
import { useState } from 'react';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const p = sample.phone;

/** AIV-P1-358: the filter tabs scroll sideways on a phone; a header's other actions sit behind "Actions". */
export function PhoneControlsSection() {
  const [value, setValue] = useState('assessing');
  return (
    <Section id="phone" title={sample.sections.phone}>
      <State title={p.tabsLabel}>
        <FilterTabs
          label={p.tabsLabel}
          value={value}
          onValueChange={setValue}
          tabs={p.tabs.map(([tab, label, count]) => ({ value: tab, label, count }))}
        />
      </State>
      <State title={p.actionsTitle}>
        <ActionsMenu label={p.actions} primary={<Button variant="primary">{p.primary}</Button>}>
          {p.others.map((label) => (
            <Button key={label}>{label}</Button>
          ))}
        </ActionsMenu>
      </State>
    </Section>
  );
}
