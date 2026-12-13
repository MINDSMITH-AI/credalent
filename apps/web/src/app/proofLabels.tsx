import type { getTranslations } from '@credalent/i18n';
import { EvidenceHighlight } from '@credalent/ui';
import type { ProofLabels } from '@/features/sign-in/components/AuthPage.tsx';

/** The panel's card is fixed: a synthetic candidate scored 72 of 100, up to 85 if the claim holds (R-SignIn). */
const BACKED = 72;
const UP_TO = 85;

/** The panel's candidate (synthetic cast): its words from i18n, the cited phrase as the one highlight. */
export function proofLabels(t: Awaited<ReturnType<typeof getTranslations>>): ProofLabels {
  const text = t('signIn.proof.evidence');
  const cited = t('signIn.proof.cited');
  const start = text.indexOf(cited);
  return {
    name: t('signIn.proof.name'),
    role: t('signIn.proof.role'),
    backed: BACKED,
    upTo: UP_TO,
    ringLabel: t('score.backedUpToCompact', { backed: BACKED, upTo: UP_TO }),
    unit: t('signIn.proof.unit'),
    upToLine: t('signIn.proof.upTo', { upTo: UP_TO }),
    unavailable: t('score.unavailable'),
    evidence: (
      <EvidenceHighlight
        text={text}
        citations={start < 0 ? [] : [{ start, end: start + cited.length, sourceId: 'proof' }]}
        markLabel={t('signIn.proof.markLabel')}
        source={t('signIn.proof.source')}
      />
    ),
  };
}
