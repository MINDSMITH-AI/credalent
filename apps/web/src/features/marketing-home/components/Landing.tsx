// AIV-P1-531: the approved public design supersedes the separate R-Website and CHome hero and value layouts.
// On phones the headline renders immediately and a compact portrait leaves more room for the example (AIV-P1-531).
// The portraits are decorative, fictional illustrations. No applicant image or job data is requested here.
import { Tile } from '@credalent/ui';
import {
  BriefcaseBusiness,
  CircleCheck,
  FileSearch,
  FolderOpen,
  Layers,
  ListChecks,
  MessagesSquare,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';
import Image from 'next/image';
import type { ReactNode } from 'react';
import { column } from '../domain/layout.ts';

type HeroProps = {
  candidate?: boolean;
  eyebrow: string;
  headline: ReactNode;
  lead: string;
  note: ReactNode;
  actions: ReactNode;
  children: ReactNode;
};
export function Hero({ candidate, eyebrow, headline, lead, note, actions, children }: HeroProps) {
  const photo = candidate ? '/brand/talent' : '/brand/hiring';
  const Icon = candidate ? BriefcaseBusiness : Layers;
  const Check = candidate ? CircleCheck : ShieldCheck;
  return (
    <section className="mk-hero">
      <picture className="mk-photo">
        <source media="(max-width: 800px)" srcSet={`${photo}-small.webp`} />
        <Image
          alt=""
          src={`${photo}.webp`}
          width={1536}
          height={1024}
          unoptimized
          loading="eager"
          fetchPriority="high"
        />
      </picture>
      <div className={`${column} mk-stage`}>
        <div className="mk-pitch">
          <p className="mk-kicker">
            <Icon size={21} aria-hidden />
            {eyebrow}
          </p>
          <h1 className="font-display font-bold">{headline}</h1>
          <p className="mk-lead">{lead}</p>
          <div className="mk-actions">{actions}</div>
          <div className="mk-note">
            <Check aria-hidden size={17} />
            {note}
          </div>
        </div>
        <div className="mk-float">{children}</div>
      </div>
    </section>
  );
}

export function Benefits({
  items,
  candidate = false,
  label,
}: {
  items: readonly { title: string; body: string }[];
  candidate?: boolean;
  label?: string;
}) {
  const icons = candidate ? [ListChecks, FolderOpen, UsersRound] : [ListChecks, FileSearch, MessagesSquare];
  const Heading = candidate ? 'h3' : 'h2';
  return (
    <section className="border-y border-border bg-surface">
      {label && <h2 className="sr-only">{label}</h2>}
      <ul className={`${column} mk-benefits`}>
        {items.map(({ title, body }, i) => {
          const Icon = icons[i] ?? ListChecks;
          return (
            <li key={title}>
              <Tile>
                <Icon size={24} />
              </Tile>
              <div>
                <Heading className="font-bold">{title}</Heading>
                <p>{body}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
