// AIV-P2-217: joining from an invitation (11.7, docs/01-design/artboards/R-Join.dc.html): the step on the left, "As a
// <role> you can" on the ink panel. Deviations from the artboard:
// - the lead reads "<inviter> invited you to <workspace> as <role>." (the workspace is named too), and the inviter's
//   words are signed with their name only, not "<name>, <job title>"; an inviter whose account has no name is not named
//   by their email on a public page: the lead then says "<workspace> invited you to Credalent as <role>" (AIV-P2-209);
// - "Your name" is asked after sign-in, on this page beside "Join <workspace>", and only of an account with no name:
//   joining is a POST by the signed-in person, and a typed name must not travel through the identity provider in a URL
//   or cookie (AGENTS.md 1.2);
// - "Continue with email" does not show the invited address (it would be in the page for anyone holding the link), and
//   there is no "Continue with Microsoft" (not built); Google shows only where it is configured;
// - no "One more step to stay safe" screen: the second step is the identity provider's own;
// - a wrong account, a refusal and the invalid link are states the artboard does not draw: they keep the built wording;
// - the panel is the shared Panel (rounded, with a margin, its points 16 px), as on the sign-in page, not a square
//   full-height one with 18 px points; the layout stacks below 780 px with the step first (AuthPage.tsx);
// - the "can" lines are worded to what the workspaces module allows each role (ADR-029 point 9), not the artboard's
//   three; a first step the member may not open is left out, and the lead counts the steps shown;
// - "See how a score is made" opens the website's "Who makes the call?" answers, which every role can read, not a
//   candidate's profile; the jobs step shows the workspace's name under it;
// - the panel's last line reads "People decide", not "You decide": every role reads it, and not every role may record a
//   decision (AIV-P1-778).
import { CheckIcon, Logo, Panel } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** The ink panel: "As a recruiter you can", its lines, and who decides. */
export type JoinPanel = {
  /** The panel's landmark name. */
  label: string;
  title: string;
  lines: readonly string[];
  decide: string;
};

type JoinPageProps = {
  wordmark: string;
  /** "Step 1 of 3": the bar's words, for a screen reader. */
  stepLabel: string;
  step: 1 | 2 | 3;
  title: string;
  lead: ReactNode;
  panel: JoinPanel;
  children: ReactNode;
};

const pad = 'min-w-0 p-[clamp(28px,5vw,72px)]';

export function JoinPage({ wordmark, stepLabel, step, title, lead, panel, children }: JoinPageProps) {
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text min-[780px]:flex-row">
      <main id="content" tabIndex={-1} className={`${pad} flex flex-col gap-15 min-[780px]:flex-[1_1_420px]`}>
        <Link href="/" className="self-start no-underline">
          <Logo wordmark={wordmark} />
        </Link>
        <div className="flex w-full max-w-[470px] flex-col gap-6">
          <div>
            <p className="sr-only">{stepLabel}</p>
            <div aria-hidden="true" className="flex gap-2">
              {[1, 2, 3].map((n) => (
                <span
                  key={n}
                  className={`h-1.25 flex-1 rounded-full ${n <= step ? 'bg-score-fill' : 'bg-score-track'}`}
                />
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <h1 className="font-display text-title text-balance">{title}</h1>
              <p className="text-lead text-text-2">{lead}</p>
            </div>
            {children}
          </div>
        </div>
      </main>
      <aside aria-label={panel.label} className="m-4 flex min-[780px]:flex-[1_1_420px]">
        <Panel
          title={<span className="block text-balance">{panel.title}</span>}
          action={
            <>
              {panel.lines.length > 0 && (
                <ul className="flex flex-col gap-4 text-lead text-on-panel">
                  {panel.lines.map((line) => (
                    <li key={line} className="flex items-center gap-4">
                      <CheckIcon className="size-5.5 shrink-0 text-brand-mint" />
                      {line}
                    </li>
                  ))}
                </ul>
              )}
              <p className="max-w-prose text-lead text-on-panel-2">{panel.decide}</p>
            </>
          }
          className="public-ink flex-1 justify-center gap-7 p-[clamp(28px,5vw,56px)]"
        />
      </aside>
    </div>
  );
}
