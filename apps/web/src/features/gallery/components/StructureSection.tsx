'use client';

import {
  Accordion,
  Agent,
  Button,
  Card,
  Chain,
  Empty,
  EvidenceHighlight,
  Link,
  Note,
  LockedButton,
  LockedMoreProvider,
  LockedState,
  Panel,
  Stepper,
  Steps,
  TaskList,
  Rank,
  Tile,
} from '@credalent/ui';
import { useState } from 'react';
import { sample } from '../domain/sample.ts';
import { Section } from './Section.tsx';

const x = sample.structure;

/** Credalent Blue structure (AIV-P1-504): tile, note, agent strip, task queue, empty state, steps, chain, expandable, panel, link. */
export function StructureSection() {
  const [weight, setWeight] = useState(20);
  return (
    <Section id="structure" title={sample.sections.structure}>
      <div className="flex flex-wrap items-center gap-2">
        {(['brand', 'ok', 'warn', 'err', 'ai'] as const).map((tone) => (
          <Tile key={tone} tone={tone}>
            {x.tileLabel}
          </Tile>
        ))}
        {[1, 2, 3].map((n) => (
          <Rank key={n} n={n} />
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
        actions={x.agentActions}
        confirmNote={x.agentNote}
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(['default', 'ink', 'raised', 'page', 'inset', 'menu'] as const).map((tone) => (
          <Card key={tone} tone={tone}>
            {tone}
          </Card>
        ))}
        <Card as="fieldset" tone="inset" legend={x.tileLabel}>
          {x.note}
        </Card>
      </div>
      <Card flush>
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
      </Card>
      <Empty
        tile={<Tile>{x.tileLabel}</Tile>}
        title={x.emptyTitle}
        action={<Button variant="primary">{x.emptyAction}</Button>}
      >
        {x.emptyBody}
      </Empty>
      <LockedMoreProvider value={<a href="#locked">{x.lockedMore}</a>}>
        <LockedState title={x.lockedTitle}>{x.lockedBody}</LockedState>
      </LockedMoreProvider>
      <LockedButton reason={x.lockedReason}>{x.lockedAction}</LockedButton>
      <Steps label={x.stepsLabel} steps={x.steps} current={1} doneLabel={x.done} />
      <Stepper
        value={weight}
        min={1}
        max={100}
        step={5}
        onValueChange={setWeight}
        valueText={`${weight}%`}
        label={x.stepper.label}
        decreaseLabel={x.stepper.lower}
        increaseLabel={x.stepper.raise}
      />
      {/* At its lower bound: minus is marked unavailable and stays focusable. */}
      <Stepper
        value={1}
        min={1}
        max={100}
        step={5}
        onValueChange={() => undefined}
        valueText="1%"
        label={x.stepper.atBound}
        decreaseLabel={x.stepper.lower}
        increaseLabel={x.stepper.raise}
      />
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
            source={x.source}
          />
        </p>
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
