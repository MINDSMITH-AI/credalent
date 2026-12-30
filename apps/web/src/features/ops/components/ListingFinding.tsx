import type { ListingFlag } from '@credalent/jobs';
import { useTranslations } from '@credalent/i18n/react';
import { findingKey } from '../domain/moderation.ts';

/** What the rules found in a listing, in the operator's words: one line for a photo or age rule, one for each other rule. */
export function ListingFinding({ flags }: { flags: ListingFlag[] }) {
  const t = useTranslations('ops.moderation.finding');
  const finding = findingKey(flags);
  const age = flags.find((f) => f.rule === 'age')?.limit;
  return (
    <>
      {finding && <p className="text-body text-text-2">{t(finding, { age: age ?? 0 })}</p>}
      {(['gender', 'marital', 'nationality', 'pay'] as const).map(
        (rule) =>
          flags.some((f) => f.rule === rule) && (
            <p key={rule} className="text-body text-text-2">
              {t(rule)}
            </p>
          ),
      )}
    </>
  );
}
