// AIV-P1-531: the approved public design supersedes the separate R-Website and CHome hero and value layouts.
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
  const Icon = candidate ? BriefcaseBusiness : Layers;
  const Check = candidate ? CircleCheck : ShieldCheck;
  return (
    <section className="mk-hero">
      <div className="mk-photo">
        <Image
          alt=""
          src={candidate ? '/brand/talent.webp' : '/brand/hiring.webp'}
          width={1536}
          height={1024}
          unoptimized
          preload
        />
      </div>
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
