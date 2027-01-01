// The CPlans artboard (AIV-P4-003). Deviations:
// - The rule that holds on both plans is bold, not highlighted: the highlighter marks cited evidence only, and this page
//   is not in DESIGN.md's frozen list of exceptions.
// - The third promise says "a claim with nothing behind it", not "unproven statements": the product copy rule.
// - The headline, text sizes and buttons use the app's type scale and 44 px controls, not the artboard's clamp and 40 px.
// - The table wraps at phone width instead of scrolling sideways at 640 px, so nothing is off screen.
// - A Plus member gets "Your plan" and no footer: the artboard draws the signed-out page only.
// - No Plus tool is built (AIV-P1-802): Plus cells read "Still being built", not "Included", and there is no
//   "Start Plus" button. The artboard draws both.
// - The promises about tailoring and the portfolio say what the tool will do, not does, for the same reason.
// - The header and footer are the candidate shell's (no Portfolio link until that page exists).
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card, CheckIcon, ClockIcon } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PLAN_ROWS, type PlanCell, type PlanState } from '../domain/plans.ts';

export type PlansProps = {
  state: PlanState;
  /** Formatted on the server from billing's price, so the page and the payment never disagree. */
  freePrice: string;
  plusPrice: string;
};

const cell = 'border-t border-border px-2 py-4 align-top sm:px-3';
const plusColumn = 'bg-surface-subtle pe-3 sm:pe-5';
const bold = (chunks: ReactNode) => <strong className="text-text">{chunks}</strong>;
const PROMISES = ['invents', 'control', 'claims'] as const;

export function Plans({ state, freePrice, plusPrice }: PlansProps) {
  const t = useTranslations('candidate.plans');
  const home = useTranslations('candidate.home');
  const value = (kind: PlanCell) =>
    kind === 'included' ? (
      <>
        <CheckIcon className="size-4.5 text-ok-text" />
        <span className="sr-only">{t('included')}</span>
      </>
    ) : kind === 'none' ? (
      <span className="text-meta text-text-2">{t('notIncluded')}</span>
    ) : kind === 'building' ? (
      <span className="flex items-start gap-2 text-meta text-text-2">
        <ClockIcon className="mt-1 size-3.5 shrink-0" />
        {t('building')}
      </span>
    ) : (
      t('cvCheckFree')
    );
  return (
    <>
      <div className="flex max-w-190 flex-col gap-3">
        <h1 className="font-display text-title text-balance text-text">{t('title')}</h1>
        <p className="text-lead text-text-2">{t.rich('rule', { rule: bold })}</p>
      </div>
      <Card as="section" flush>
        <table className="w-full table-fixed border-collapse text-start text-body text-text">
          <caption className="sr-only">{t('tableLabel')}</caption>
          <thead>
            <tr>
              <th scope="col" className="w-1/2">
                <span className="sr-only">{t('feature')}</span>
              </th>
              <th scope="col" className="px-2 py-5 text-start align-top sm:px-3">
                <span className="block font-display text-section">{t('free')}</span>
                <span className="block font-normal tabular-nums">{freePrice}</span>
              </th>
              <th scope="col" className={`px-2 py-5 text-start align-top sm:px-3 ${plusColumn}`}>
                <span className="block font-display text-section">{t('plus')}</span>
                <span className="block font-normal tabular-nums">{t('plusPrice', { price: plusPrice })}</span>
                {/* Not a Chip: it never wraps, and this column is narrow on a phone. */}
                {state === 'plus' && (
                  <span className="mt-2 flex items-start gap-2 text-meta text-ok-text">
                    <CheckIcon className="mt-1 size-3.5 shrink-0" />
                    <strong>{t('yourPlan')}</strong>
                  </span>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {PLAN_ROWS.map(({ key, free, plus }) => (
              <tr key={key}>
                <th scope="row" className={`${cell} ps-3 text-start sm:ps-5`}>
                  <span className="block">{t(`rows.${key}.name`)}</span>
                  <span className="block text-meta font-normal wrap-anywhere text-text-2">{t(`rows.${key}.line`)}</span>
                </th>
                <td className={cell}>{value(free)}</td>
                <td className={`${cell} ${plusColumn}`}>{value(plus)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {state !== 'plus' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
            <p className="max-w-140 text-body text-text-2">{home('plusBody')}</p>
            <Link href="/jobs" className={buttonClassName('secondary')}>
              {t('stayFree')}
            </Link>
          </div>
        )}
      </Card>
      <section className="grid gap-x-10 gap-y-6 md:grid-cols-3">
        {PROMISES.map((key) => (
          <div key={key} className="flex flex-col gap-2 border-t-2 border-text pt-3">
            <h2 className="text-card text-text">{t(`promises.${key}.title`)}</h2>
            <p className="text-lead text-text-2">{t(`promises.${key}.body`)}</p>
          </div>
        ))}
      </section>
    </>
  );
}
