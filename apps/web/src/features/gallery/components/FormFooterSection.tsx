'use client';

import { Button, FormFooter } from '@credalent/ui';
import { Archive } from 'lucide-react';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const f = sample.formFooter;

/** The page form's footer bar: clean, with unsaved changes, and with a failed save (AIV-P1-568). */
export function FormFooterSection() {
  const bar = (props: { unsaved?: string; error?: string }) => (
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
      <Button>{f.saveDraft}</Button>
      <Button variant="primary">{f.publish}</Button>
    </FormFooter>
  );
  return (
    <Section id="form-footer" title={sample.sections.formFooter}>
      <State title={f.states.clean}>{bar({})}</State>
      <State title={f.states.unsaved}>{bar({ unsaved: f.unsaved })}</State>
      <State title={f.states.failed}>{bar({ unsaved: f.unsaved, error: f.error })}</State>
    </Section>
  );
}
