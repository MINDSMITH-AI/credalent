import { buttonClassName, Panel } from '@credalent/ui';
import type { ReactNode } from 'react';
import { links } from '../domain/links.ts';
import { column, sectionTitle } from '../domain/layout.ts';
import { DrawnRule, Reveal } from './Reveal.tsx';

export type TrustAndPilotProps = {
  trustTitle: string;
  principles: readonly { title: string; body: string }[];
  pilotEyebrow: string;
  pilotTitle: ReactNode;
  pilotBody: string;
  createWorkspace: string;
};

/**
 * The trust principles (not on the R-Website artboard, kept: they state the safety rules) and the pilot band, an ink
 * Panel (AIV-P1-516). Deviation: the band's "Sign in" link is gone, the header has it.
 */
export function TrustAndPilot(p: TrustAndPilotProps) {
  return (
    <>
      <section
        aria-labelledby="why-trust-it"
        className={`${column} flex flex-col gap-8 pt-[clamp(40px,5vw,72px)] pb-[clamp(56px,7vw,104px)]`}
      >
        <h2 id="why-trust-it" tabIndex={-1} className={`${sectionTitle} max-w-[22ch]`}>
          {p.trustTitle}
        </h2>
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(250px,100%),1fr))] gap-x-10 gap-y-8">
          {p.principles.map((pr, i) => (
            <li key={pr.title} className="flex flex-col gap-2">
              <span className="mb-3">
                <DrawnRule index={i} />
              </span>
              <h3 className="text-section">{pr.title}</h3>
              <p className="text-[16px] leading-6 text-text-2">{pr.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <div className={`${column} pb-[clamp(56px,7vw,104px)]`}>
        <Reveal>
          <Panel
            eyebrow={p.pilotEyebrow}
            title={p.pilotTitle}
            action={
              // Secondary: the hero holds the page's one primary (DESIGN.md).
              <a className={buttonClassName('secondary', 'large')} href={links.signUp}>
                {p.createWorkspace}
              </a>
            }
            className="p-[clamp(28px,5vw,48px)]"
          >
            {p.pilotBody}
          </Panel>
        </Reveal>
      </div>
    </>
  );
}
