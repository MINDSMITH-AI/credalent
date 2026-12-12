'use client';

import {
  Accordion,
  Agent,
  Button,
  Chain,
  Empty,
  EvidenceHighlight,
  Link,
  Note,
  Panel,
  SourceLine,
  Steps,
  TaskList,
  Tile,
} from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section } from './Section.tsx';

const x = sample.structure;

/** Credalent Blue structure (AIV-P1-504): tile, note, agent strip, task queue, empty state, steps, chain, expandable, panel, link. */
export function StructureSection() {
  return (
    <Section id="structure" title={sample.sections.structure}>
      <div className="flex flex-wrap items-center gap-2">
        {(['brand', 'ok', 'warn', 'err', 'ai'] as const).map((tone) => (
          <Tile key={tone} tone={tone}>
            {x.tileLabel}
          </Tile>
        ))}
        <Link href="#structure">{x.link}</Link>
      </div>
      <Note>{x.note}</Note>
      <Note tone="ok" lead={x.notes.ok}>
        {x.note}
      </Note>
      <Note tone="warn" lead={x.notes.warn}>
        {x.note}
      </Note>
      <Note tone="err" lead={x.notes.err}>
        {x.note}
      </Note>
      <Note tone="ai" lead={x.notes.ai}>
        {x.note}
      </Note>
      <Agent
        prompt={x.agentPrompt}
        suggestions={x.agentSuggestions}
        onSelect={() => undefined}
        tools={['get_ranking', 'choose_for_interview']}
        confirmNote={x.agentNote}
      />
      <div className="overflow-hidden rounded-card border border-border bg-surface">
        <TaskList
          tasks={x.tasks.map((task) => ({
            id: task.id,
            icon: x.tileLabel,
            ...(task.id === 'bounced' ? { tone: 'err' as const } : {}),
            title: task.title,
            context: task.context,
            actionLabel: task.action,
            onAction: () => undefined,
          }))}
        />
      </div>
      <Empty
        tile={<Tile>{x.tileLabel}</Tile>}
        title={x.emptyTitle}
        action={<Button variant="primary">{x.emptyAction}</Button>}
      >
        {x.emptyBody}
      </Empty>
      <Steps label={x.stepsLabel} steps={x.steps} current={1} doneLabel={x.done} />
      <Chain label={x.chainLabel} nodes={x.chain} verified />
      <Accordion
        title={x.expandTitle}
        meta={x.expandMeta}
        toggleLabel={x.expandToggle}
        leading={<Tile tone="warn">{x.tileLabel}</Tile>}
        action={<Link href="#structure">{x.expandAction}</Link>}
        defaultOpen
      >
        <p>
          <EvidenceHighlight
            text={x.fact}
            citations={[{ start: 0, end: x.fact.length - 1, sourceId: 'src-1' }]}
            markLabel={x.cited}
          />
        </p>
        <SourceLine>{x.source}</SourceLine>
        <p>{x.expandBody}</p>
      </Accordion>
      <Panel
        eyebrow={x.panelEyebrow}
        title={x.panelTitle}
        action={
          <Button variant="primary" size="large">
            {x.panelAction}
          </Button>
        }
      >
        {x.panelBody}
      </Panel>
    </Section>
  );
}
