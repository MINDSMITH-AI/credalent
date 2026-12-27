'use client';

import { Button, FormFooter } from '@credalent/ui';
import { Archive } from 'lucide-react';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const f = sample.formFooter;

/** The page's bottom bar (AIV-P1-760): clean, with unsaved changes, with a failed save, and when a second person approves. */
export function FormFooterSection() {
  const bar = (props: { unsaved?: string; error?: string; note?: string }) => (
    <FormFooter
      {...props}
      destructive={
        <Button variant="destructive">
          <Archive aria-hidden="true" className="size-4" />
          {f.archive}
        </Button>
      }
    >
      <Button variant="ghost">{f.cancel}</Button>
      <Button variant="primary">{f.save}</Button>
    </FormFooter>
  );
  return (
    <Section id="form-footer" title={sample.sections.formFooter}>
      <State title={f.states.clean}>{bar({})}</State>
      <State title={f.states.unsaved}>{bar({ unsaved: f.unsaved })}</State>
      <State title={f.states.failed}>{bar({ unsaved: f.unsaved, error: f.error })}</State>
      <State title={f.states.asks}>{bar({ note: f.note })}</State>
    </Section>
  );
}
