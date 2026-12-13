import type { getTranslations } from '@credalent/i18n';
import { EvidenceHighlight } from '@credalent/ui';
import type { ProofLabels } from '@/features/sign-in/components/AuthPage.tsx';

/** The sample on the panel is fixed: a synthetic candidate scored 68 of 100, up to 84 if the claim holds. */
const BACKED = 68;
const UP_TO = 84;

/** The panel's sample candidate (synthetic cast): its words from i18n, the cited phrase as the one highlight. */
export function proofLabels(t: Awaited<ReturnType<typeof getTranslations>>): ProofLabels {
  const text = t('signIn.proof.evidence');
  const cited = t('signIn.proof.cited');
  const start = text.indexOf(cited);
  return {
    name: t('signIn.proof.name'),
    role: t('signIn.proof.role'),
    sample: t('signIn.proof.sample'),
    backed: BACKED,
    upTo: UP_TO,
    ringLabel: t('score.backedUpToCompact', { backed: BACKED, upTo: UP_TO }),
    unit: t('signIn.proof.unit'),
    upToLine: t('signIn.proof.upTo', { upTo: UP_TO }),
    unavailable: t('score.unavailable'),
    evidence: (
      <EvidenceHighlight
        text={text}
        citations={start < 0 ? [] : [{ start, end: start + cited.length, sourceId: 'sample' }]}
        markLabel={t('signIn.proof.markLabel')}
        source={t('signIn.proof.source')}
      />
    ),
  };
}
