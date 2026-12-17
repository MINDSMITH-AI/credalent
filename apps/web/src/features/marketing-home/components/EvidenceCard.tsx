'use client';

import {
  Card,
  Dialog,
  EvidenceHighlight,
  ProvenanceTag,
  Ring,
  ScoreWithUncertainty,
  StrengthMeter,
  type Citation,
} from '@credalent/ui';
import { motion, useReducedMotion, useSpring } from 'motion/react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { ArrowRight, BadgeCheck } from 'lucide-react';
import { more } from '../domain/layout.ts';
import { playsIntro } from '../domain/hero.ts';

export type EvidenceCardLabels = {
  name: string;
  role: string;
  /** Fixed accessible name of the score (WCAG 4.1.2). */
  scoreName: string;
  /** Plain strings, not formatters: a Server Component renders this client one, and functions do not serialise. */
  backed: string;
  caption: string;
  upTo: string;
  unavailable: string;
  competency: string;
  weight: string;
  strength: string;
  provenance: string;
  markLabel: string;
  sources: string;
  sourceRepo: string;
  sourceCi: string;
  synthetic: string;
  sample: string;
  view: string;
  close: string;
  question: string;
  limit: string;
  unit: string;
  backedTitle: string;
  summary: string;
};

export type EvidenceCardProps = {
  backed: number;
  upTo: number;
  evidence: string;
  citations: Citation[];
  labels: EvidenceCardLabels;
};

// The shared ring keeps the final figure readable while the arc and cited words animate.
const MotionCard = motion.create(Card);

export function EvidenceCard({ backed, upTo, evidence, citations, labels: l }: EvidenceCardProps) {
  const cited = (
    <EvidenceHighlight text={evidence} citations={citations} markLabel={l.markLabel} source={l.sourceRepo} />
  );
  const ref = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion() ?? false;
  const [stage, setStage] = useState<'final' | 'ready' | 'play'>('final');
  const tiltX = useSpring(0, { stiffness: 160, damping: 18 });
  const tiltY = useSpring(0, { stiffness: 160, damping: 18 });

  useEffect(() => {
    const card = ref.current;
    if (!card) return;
    const box = card.getBoundingClientRect();
    const onScreen = box.top < window.innerHeight && box.bottom > 0;
    // The card's wrapper carries the hero entrance (mk-rise), so its opacity says whether anyone can see the card yet.
    const entranceOpacity = Number(getComputedStyle(card.parentElement ?? card).opacity);
    if (!playsIntro({ reducedMotion, onScreen, entranceOpacity })) {
      setStage('final');
      return;
    }
    setStage('ready');
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen.disconnect();
        setStage('play');
      },
      { threshold: 0.4 },
    );
    seen.observe(card);
    return () => seen.disconnect();
  }, [reducedMotion]);

  const tilt = (e: PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    tiltY.set(((e.clientX - r.left) / r.width - 0.5) * 5);
    tiltX.set(-((e.clientY - r.top) / r.height - 0.5) * 5);
  };
  const rest = () => {
    tiltX.set(0);
    tiltY.set(0);
  };

  return (
    <MotionCard
      tone="raised"
      flush
      ref={ref}
      data-stage={stage}
      onPointerMove={tilt}
      onPointerLeave={rest}
      style={{ rotateX: tiltX, rotateY: tiltY, transformPerspective: 1200 }}
      className="mk-card mk-sample relative"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2>{l.name}</h2>
          <p>{l.role}</p>
        </div>
        <span className="mk-tag">{l.sample}</span>
      </div>
      <div className="mk-score">
        <Ring
          size="compact"
          value={backed}
          upTo={upTo}
          unit={l.unit}
          label={l.scoreName}
          unavailableLabel={l.unavailable}
        />
        <div>
          <b>{l.backedTitle}</b>
          <p>{l.upTo}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-border pt-3 text-body">
        <BadgeCheck size={19} className="shrink-0 text-ok-text" aria-hidden />
        <span className="min-w-0 wrap-anywhere [&_mark]:font-bold [&_.font-mono]:tracking-tighter">{cited}</span>
      </div>
      <Dialog
        title={l.name}
        description={l.synthetic}
        closeLabel={l.close}
        trigger={
          <button className={more} type="button">
            {l.view}
            <ArrowRight aria-hidden size={17} className="rtl:-scale-x-100" />
          </button>
        }
      >
        <div className="flex flex-col gap-4">
          <ScoreWithUncertainty
            backed={backed}
            upTo={upTo}
            backedLabel={() => l.backed}
            captionLabel={() => l.caption}
            upToLabel={() => l.upTo}
            unavailableLabel={l.unavailable}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">
              {l.competency} {l.weight}
            </h3>
            <StrengthMeter strength="strong" label={l.strength} />
          </div>
          <div>
            <ProvenanceTag provenance="corroborated" label={l.provenance} />
          </div>
          <ul aria-label={l.sources} className="grid gap-4">
            <li>
              <p className="wrap-anywhere">{cited}</p>
            </li>
            <li>
              <b className="text-label">{l.sourceCi}</b>
              <p>{l.summary}</p>
            </li>
          </ul>
          <p className="border-s-4 border-score-fill bg-bg p-4">{l.question}</p>
          <p className="text-meta text-text-2">{l.limit}</p>
        </div>
      </Dialog>
    </MotionCard>
  );
}
