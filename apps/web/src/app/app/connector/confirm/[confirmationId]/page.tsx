import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadConfirm } from '@/features/mcp-confirm/services/loadConfirm.ts';
import { AuthPage, mintMark } from '@/features/sign-in/components/AuthPage.tsx';
import { ConfirmClient } from './ConfirmClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('mcpConfirm.pageTitle'), robots: { index: false, follow: false } };
}

/**
 * Where a member confirms a change that contacts or moves a candidate, prepared in ChatGPT or Claude (AIV-P1-548, ADR-021
 * point 3c). Outside the recruiter shell, in the consent page's frame. Signed out, the proxy sends them to sign in and
 * back here; the URL holds the opaque id only.
 */
export default async function ConfirmPage({ params }: PageProps<'/app/connector/confirm/[confirmationId]'>) {
  const { confirmationId } = await params;
  const loaded = await loadConfirm(confirmationId);
  if (!loaded) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <AuthPage
      wordmark={t('shell.wordmark')}
      panelLabel={t('signIn.panelLabel')}
      headline={t.rich('signIn.headline', { mark: mintMark })}
      points={[t('signIn.points.cites'), t('signIn.points.claims'), t('signIn.points.people')]}
      title={t('mcpConfirm.title')}
      lead={t('mcpConfirm.lead')}
    >
      <ConfirmClient
        id={confirmationId}
        loaded={loaded}
        labels={{
          preview: t('mcpConfirm.preview'),
          result: t('mcpConfirm.result'),
          confirm: t('mcpConfirm.confirm'),
          confirming: t('mcpConfirm.confirming'),
          saveForbidden: t('access.forbidden'),
          saveFailed: t('mcpConfirm.failed'),
        }}
      />
    </AuthPage>
  );
}
