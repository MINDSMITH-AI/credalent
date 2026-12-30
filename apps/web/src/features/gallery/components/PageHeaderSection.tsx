'use client';

import {
  Agent,
  AgentPreferenceProvider,
  Breadcrumb,
  Button,
  FilterTabs,
  PageHeader,
  Pager,
  PageTabs,
  Toolbar,
  ToolbarSearch,
  ToolbarSelect,
} from '@credalent/ui';
import { useState } from 'react';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const h = sample.pageHeader;

/** The shared recruiter page header (AIV-P1-338): optional back link, H1, one line, one primary action at the right. */
export function PageHeaderSection() {
  return (
    <Section id="pageheader" title={sample.sections.pageHeader}>
      {/* First on the page, so a hidden strip's button lands in this header's slot. */}
      <State title={h.system}>
        <PageSystem />
      </State>
      <State title={h.list}>
        <PageHeader
          as="h2"
          title={h.title}
          description={h.lead}
          actions={<Button variant="primary">{h.action}</Button>}
        />
      </State>
      <State title={h.pager.title}>
        <PagerState />
      </State>
      <State title={h.tabsTitle}>
        <PageHeader
          as="h2"
          title={h.title}
          tabs={<PageTabs label={h.pageTabsLabel} tabs={[...h.pageTabs]} current="#pageheader" />}
        />
      </State>
      <State title={h.breadcrumb.title}>
        <div className="flex flex-col gap-6">
          <PageHeader
            as="h2"
            breadcrumb={
              <Breadcrumb
                label={h.breadcrumb.label}
                items={[
                  <a key="jobs" href="#pageheader">
                    {h.breadcrumb.jobs}
                  </a>,
                  h.breadcrumb.job,
                ]}
              />
            }
            title={h.breadcrumb.job}
          />
          <PageHeader step title={h.breadcrumb.step} />
        </div>
      </State>
      <State title={h.detail}>
        <PageHeader
          as="h2"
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

function PagerState() {
  const [page, setPage] = useState(0);
  const { summary, status, label, previousLabel, nextLabel } = h.pager;
  const words = { label, previousLabel, nextLabel };
  return (
    <Pager {...words} page={page} pages={3} onPage={setPage} summary={summary} status={`${status} ${page + 1} / 3`} />
  );
}

function PageSystem() {
  const [hidden, setHidden] = useState(false);
  const [tab, setTab] = useState('active');
  const [client, setClient] = useState('');
  const { prompt, suggestion, can, ...words } = h.agent;
  return (
    <AgentPreferenceProvider value={{ hidden, onChange: setHidden, ...words }}>
      <div className="flex flex-col gap-6">
        <PageHeader as="h2" title={h.title} description={h.lead} />
        <Agent
          prompt={prompt}
          suggestions={[{ id: 'a', label: suggestion }]}
          onSelect={() => undefined}
          actions={[can]}
        />
        <Toolbar
          label={h.toolbar}
          start={<FilterTabs bare label={h.toolbar} tabs={[...h.tabs]} value={tab} onValueChange={setTab} />}
          end={
            <>
              <ToolbarSearch label={h.search} />
              <ToolbarSelect label={h.selectLabel} value={client} onValueChange={setClient} options={h.options} />
            </>
          }
        />
      </div>
    </AgentPreferenceProvider>
  );
}
