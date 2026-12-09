import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';

type AuthPageProps = {
  wordmark: string;
  /** The display headline; the page wraps "evidence" in the highlighter. */
  headline: ReactNode;
  /** One line under the headline on the ink panel (the SignIn artboard); omitted on pages with no promise to add. */
  panelLead?: string;
  points: readonly string[];
  /** The decorative score and evidence cards the artboard floats on the ink panel. */
  proof?: ProofLabels;
  title: string;
  lead: string;
  children: ReactNode;
};

export type ProofLabels = { name: string; role: string; score: string; evidence: ReactNode; source: string };

/** Decorative and hidden from assistive technology: a sample ranked candidate (synthetic cast), shown on wide screens. */
function Proof({ name, role, score, evidence, source }: ProofLabels) {
  return (
    <div aria-hidden="true" className="relative mt-2 hidden h-56 min-[900px]:block">
      <div className="absolute start-0 top-2 flex w-[min(100%,380px)] -rotate-2 flex-col gap-3 rounded-[18px] border border-border-strong bg-bg/40 p-5 shadow-pop backdrop-blur-md">
        <span className="flex items-baseline justify-between gap-3">
          <span className="flex flex-col">
            <span className="font-bold">{name}</span>
            <span className="text-meta text-text-2">{role}</span>
          </span>
          <span className="font-display text-[28px] font-bold">{score}</span>
        </span>
        <span className="relative block h-2.5 rounded-full bg-border-strong">
          <span className="absolute start-0 top-0 h-2.5 w-[68%] rounded-full bg-text" />
        </span>
      </div>
      <div
        data-theme="light"
        className="absolute end-0 top-24 flex w-72 rotate-3 flex-col gap-2 rounded-2xl bg-surface p-4 text-text shadow-pop"
      >
        <span className="text-[11px] font-bold tracking-[0.06em] text-text-2 uppercase">{source}</span>
        <span className="text-[14px] leading-[21px]">{evidence}</span>
      </div>
    </div>
  );
}

const check = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="mt-0.75 size-4.5 flex-none"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

/** The headline's highlighter: light tokens keep it bright on the ink panel; globals.css sweeps it in. */
export const inkMark = (chunks: ReactNode) => (
  <mark data-theme="light" className="mk-sweep rounded-tag bg-hl px-1.5 text-hl-text box-decoration-clone">
    {chunks}
  </mark>
);

const pad = 'min-w-0 p-[clamp(28px,5vw,64px)]';

/** The SignIn and SignUp artboards: the ink panel with the promise, the form on the right (stacks when narrow). */
export function AuthPage({ wordmark, headline, panelLead, points, proof, title, lead, children }: AuthPageProps) {
  return (
    // Stacked below 780 px (both columns' widths): the ink panel is then a slim band holding the logo, so on a phone the
    // form is above the fold (AIV-P1-348 A-20); the headline, lead and points join it from 640 px.
    <div className="flex min-h-screen flex-col bg-bg text-text min-[780px]:flex-row">
      {/* An ink panel: dark tokens in either theme, as on the website's pilot band. */}
      <aside
        data-theme="dark"
        style={{
          backgroundImage:
            'linear-gradient(var(--border) 1px,transparent 1px),linear-gradient(90deg,var(--border) 1px,transparent 1px)',
          backgroundSize: '44px 44px',
        }}
        className={`${pad} flex flex-none flex-col gap-10 bg-surface text-text min-[780px]:flex-[5_1_360px]`}
      >
        <Link
          href="/"
          className="flex items-center gap-2.5 self-start font-display text-[20px] font-bold tracking-[-0.01em] text-text no-underline"
        >
          <Image
            src="/brand/credalent-mark.png"
            alt=""
            width={34}
            height={34}
            className="rounded-[9px] ring-1 ring-border-strong"
          />
          {wordmark}
        </Link>
        <div className="my-auto hidden flex-col gap-6 sm:flex">
          <p className="max-w-[14ch] font-display text-[clamp(30px,3.6vw,48px)] leading-[1.08] font-bold tracking-[-0.03em]">
            {headline}
          </p>
          {panelLead && <p className="max-w-[44ch] text-[18px] leading-7 text-text-2">{panelLead}</p>}
          {proof && <Proof {...proof} />}
          <ul className="flex max-w-[40ch] flex-col gap-3.5 text-[16px] leading-6 text-text-2">
            {points.map((point) => (
              <li key={point} className="flex items-start gap-3">
                {/* Light tokens keep the check the bright highlighter on the ink panel (CHome does the same). */}
                <span data-theme="light" className="flex text-hl">
                  {check}
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <main
        id="content"
        tabIndex={-1}
        style={{ backgroundImage: 'radial-gradient(var(--border) 1px,transparent 1px)', backgroundSize: '22px 22px' }}
        className={`${pad} flex flex-1 items-center justify-center min-[780px]:flex-[6_1_420px]`}
      >
        <div className="flex w-full max-w-118 flex-col gap-6 rounded-[22px] border border-border bg-surface p-[clamp(24px,4vw,40px)] shadow-pop">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-[32px] leading-10 font-bold tracking-[-0.02em] text-balance">{title}</h1>
            <p className="text-[16px] leading-6 text-text-2">{lead}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
