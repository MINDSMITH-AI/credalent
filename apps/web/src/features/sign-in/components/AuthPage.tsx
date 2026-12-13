import { Card, Chip, Logo, Panel, Ring, SourceLine } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';

// AIV-P1-516: the sign-in and sign-up pages (R-SignIn, R-SignUp: docs/01-design/artboards/R-SignIn.dc.html) on the
// shared Panel, Logo, Ring and Chip. Also the candidate sign-in, the consent page and the no-workspace page, which pass
// their own headline and points. Deviations (listed on the sign-in and sign-up pages too):
// - the form column holds only what the tenant's own page does not own: no "Work email" field (the email is typed on the
//   tenant's page, so it never travels in a URL, AGENTS.md 1.2), no "Email me a sign-in link" and no "Continue with
//   Microsoft" (neither is built: AIV-P1-057, AIV-P1-058);
// - the panel keeps its plain-words points under the sample (AIV-P1-165 §15), which the artboard does not draw;
// - the sample is a synthetic candidate named "Sample candidate" with a Ring, not the artboard's avatar and name; the
//   evidence line and its source are the artboard's, and the cited words are the one highlight on the page;
// - the layout stacks below 780 px with the form first, so it is above the fold on a phone (AIV-P1-348 A-20).

type AuthPageProps = {
  wordmark: string;
  /** The ink panel's landmark name, from i18n: it sits beside the form's main region, so it is a named aside. */
  panelLabel: string;
  /** The display headline; the page wraps its last words in the mint mark. */
  headline: ReactNode;
  /** One line under the headline on the ink panel; omitted on pages with no promise to add. */
  panelLead?: string;
  points: readonly string[];
  /** The sample ranked candidate on the panel; omitted where it would not fit (a candidate's door). */
  proof?: ProofLabels;
  title: string;
  lead: string;
  children: ReactNode;
};

/** A sample ranked candidate (synthetic cast) with its backed score, claim range and one cited line. */
export type ProofLabels = {
  name: string;
  role: string;
  /** "Sample", beside the name: it is not a real person. */
  sample: string;
  backed: number;
  upTo: number;
  /** The ring's accessible name, with both numbers. */
  ringLabel: string;
  unit: string;
  upToLine: string;
  unavailable: string;
  evidence: ReactNode;
  source: string;
};

/** The headline's last words, in the mint of the ink panel (brand-mint is text only on that ground). */
export const mintMark = (chunks: ReactNode) => <span className="text-brand-mint">{chunks}</span>;

function Proof({
  name,
  role,
  sample,
  backed,
  upTo,
  ringLabel,
  unit,
  upToLine,
  unavailable,
  evidence,
  source,
}: ProofLabels) {
  return (
    // data-theme light: a white card on the ink panel in either theme, as the artboard draws it.
    <Card data-theme="light" contentClassName="flex flex-col gap-3" className="w-full max-w-85 shadow-float">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <b className="block text-label text-text">{name}</b>
          <span className="text-meta text-text-3">{role}</span>
        </span>
        <Chip>{sample}</Chip>
      </div>
      <div className="flex items-center gap-3">
        <Ring size="summary" value={backed} upTo={upTo} label={ringLabel} unit={unit} unavailableLabel={unavailable} />
        <span className="text-meta text-text-3">{upToLine}</span>
      </div>
      <p className="text-body text-text">{evidence}</p>
      <SourceLine>{source}</SourceLine>
    </Card>
  );
}

const pad = 'min-w-0 p-[clamp(28px,5vw,72px)]';

/** The SignIn and SignUp artboards: the form on the left, the ink panel with the promise on the right (stacks when narrow). */
export function AuthPage({
  wordmark,
  panelLabel,
  headline,
  panelLead,
  points,
  proof,
  title,
  lead,
  children,
}: AuthPageProps) {
  return (
    <div className="flex min-h-screen flex-col bg-surface text-text min-[780px]:flex-row">
      <main
        id="content"
        tabIndex={-1}
        className={`${pad} flex flex-col justify-center gap-6 min-[780px]:flex-[1_1_420px]`}
      >
        <Link href="/" className="self-start no-underline">
          <Logo wordmark={wordmark} />
        </Link>
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-title text-balance">{title}</h1>
          <p className="text-body text-text-2">{lead}</p>
        </div>
        <div className="flex max-w-110 flex-col gap-4">{children}</div>
      </main>
      <aside aria-label={panelLabel} className="m-4 flex min-[780px]:flex-[1_1_420px]">
        <Panel
          title={headline}
          action={
            <>
              {proof && <Proof {...proof} />}
              <ul className="flex max-w-prose flex-col gap-2 text-body text-on-panel-2">
                {points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </>
          }
          className="flex-1 justify-center gap-7 p-[clamp(28px,5vw,56px)]"
        >
          {panelLead}
        </Panel>
      </aside>
    </div>
  );
}
