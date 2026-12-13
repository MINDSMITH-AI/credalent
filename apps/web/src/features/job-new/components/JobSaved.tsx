import { useTranslations } from '@credalent/i18n/react';
import { Check } from 'lucide-react';

// Stable, so focus moves here once, when the scoring guide opens after the save.
const focusOnMount = (element: HTMLElement | null) => element?.focus();

/**
 * "Job saved", once, on the saved job's scoring guide after Add a job (AIV-P1-010, AIV-P1-481): version 1 is a draft,
 * and approving it on this page comes next. Deviations from the RoleNew artboard: the save moves to the scoring guide
 * (AIV-P1-481), so its "Send rubric for approval" and "See talent pool matches" are not here: the scoring guide's own
 * approval panel sends it to the hiring owner, and the job header invites one (AIV-P1-280).
 */
export function JobSaved() {
  const t = useTranslations('jobNew');
  return (
    <section className="mb-6 flex max-w-2xl flex-col gap-2">
      {/* RoleNew artboard: the ok note, a check and the words, so the colour never stands alone. */}
      <output
        tabIndex={-1}
        ref={focusOnMount}
        className="flex items-start gap-2.5 rounded-control border border-ok-border bg-ok-bg px-3.5 py-3 text-body font-semibold text-ok-text"
      >
        <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {/* A bare text node, so the focused note is the element that holds the words. */}
        {t('saved')}
      </output>
      <p className="text-body text-text-2">{t('savedNext')}</p>
    </section>
  );
}
