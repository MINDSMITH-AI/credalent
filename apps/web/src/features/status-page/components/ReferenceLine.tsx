import { useTranslations } from '@credalent/i18n/react';

/** The support reference of a crash: the server log has this digest. Nothing when there is none. */
export function ReferenceLine({ digest }: { digest: string | undefined }) {
  const t = useTranslations('errors');
  return digest ? <p className="mt-3 font-mono text-meta text-text-2">{t('reference', { digest })}</p> : null;
}
