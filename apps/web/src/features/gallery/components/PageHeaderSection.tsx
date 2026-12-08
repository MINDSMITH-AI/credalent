'use client';

import { Button, PageHeader } from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const h = sample.pageHeader;

/** The shared recruiter page header (AIV-P1-338): optional back link, H1, one line, one primary action at the right. */
export function PageHeaderSection() {
  return (
    <Section id="pageheader" title={sample.sections.pageHeader}>
      <State title={h.list}>
        <PageHeader title={h.title} description={h.lead} actions={<Button variant="primary">{h.action}</Button>} />
      </State>
      <State title={h.detail}>
        <PageHeader
          breadcrumb={
            <a href="#pageheader" className="text-meta text-text-2 underline underline-offset-2 hover:text-text">
              {h.back}
            </a>
          }
          title={h.detailTitle}
          description={h.lead}
        />
      </State>
    </Section>
  );
}
