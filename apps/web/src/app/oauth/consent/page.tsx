import { clientHost, OAuthError } from '@credalent/identity';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata, Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ConsentForm } from '@/features/oauth-consent/components/ConsentForm.tsx';
import { decideConsent } from '@/features/oauth-consent/services/decideConsent.ts';
import { switchConsentAccount } from '@/features/oauth-consent/services/switchConsentAccount.ts';
import { AuthPage, mintMark } from '@/features/sign-in/components/AuthPage.tsx';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';
import { getIdentity, getSessionUserId, signedInRecently } from '@/server/auth';
import { checkAuthorize, oauthServer, startedRecently } from '@/server/oauth';
import { getWorkspaces } from '@/server/workspace';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('oauthConsent.pageTitle') };
}

// The consent step of Credalent's authorization server (AIV-P1-224): the authorize request is checked again here,
// the person signs in through Entra External ID first when there is no session, sees which account is signed in (or
// uses another), chooses the one workspace and what the client may do (AIV-P1-417), then allows or declines.
export default async function ConsentPage({ searchParams }: PageProps<'/oauth/consent'>) {
  const server = oauthServer();
  if (!server) notFound();
  const params = Object.fromEntries(
    Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === 'string'),
  );
  let request;
  try {
    request = await checkAuthorize(params, server);
  } catch (error) {
    if (error instanceof OAuthError) notFound();
    throw error;
  }
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const shell = {
    wordmark: t('shell.wordmark'),
    panelLabel: t('signIn.panelLabel'),
    headline: t.rich('signIn.headline', { mark: mintMark }),
    points: [t('signIn.points.cites'), t('signIn.points.claims'), t('signIn.points.people')],
  };
  // AIV-P1-417: an answer more than 5 minutes after the host started the request is refused; it starts again there.
  if (!startedRecently(params))
    return (
      <AuthPage {...shell} title={t('oauthConsent.expiredTitle')} lead={t('oauthConsent.expired')}>
        {null}
      </AuthPage>
    );
  const back = `?${new URLSearchParams(params)}`;
  const userId = await getSessionUserId();
  if (!userId) redirect(signInPath('/oauth/consent', back) as Route);
  // The person's own email, on their own page, never in a URL: it names the account the client will act as.
  const user = await getIdentity().getUser(userId);
  if (!user) redirect(signInPath('/oauth/consent', back) as Route);
  // AIV-P1-398: approving needs a sign-in in the last 10 minutes (decideConsent checks it again on the post).
  if (!(await signedInRecently())) redirect(signInPath('/oauth/consent', back, undefined, 'sign_in_again') as Route);
  const [mine, active] = await Promise.all([
    getWorkspaces().listMyWorkspaces(userId),
    getWorkspaces().activeWorkspace(userId),
  ]);
  const { clientName, ...checked } = request;
  const fields = Object.fromEntries(Object.entries(checked).filter((e): e is [string, string] => e[1] !== undefined));
  // A loopback callback proves only that the code returns to this computer, not which app listens there (AIV-P1-254).
  const client = clientName ?? t('oauthConsent.localClient');
  const host = clientHost(request.client_id);
  return (
    <AuthPage {...shell} title={t('oauthConsent.title', { client })} lead={t('oauthConsent.lead', { client })}>
      <ConsentForm
        fields={fields}
        action={decideConsent}
        switchAccount={switchConsentAccount}
        workspaces={mine.map(({ id, name }) => ({ id, name }))}
        activeWorkspace={mine.some((w) => w.id === active) ? active : (mine[0]?.id ?? null)}
        labels={{
          warning: t('oauthConsent.warning', { client }),
          clientHost: host && t('oauthConsent.clientHost', { host }),
          signedInAs: t('oauthConsent.signedInAs', { email: user.email }),
          useAnother: t('oauthConsent.useAnother'),
          workspace: t('oauthConsent.workspace'),
          scope: t('oauthConsent.scope.legend', { client }),
          read: t('oauthConsent.scope.read'),
          write: t('oauthConsent.scope.write'),
          canTitle: t('oauthConsent.canTitle', { client }),
          can: [t('oauthConsent.can.read')],
          cannotTitle: t('oauthConsent.cannotTitle', { client }),
          cannot: [t('oauthConsent.cannot.private'), t('oauthConsent.cannot.decide')],
          region: t('oauthConsent.region', { client }),
          allow: t('oauthConsent.allow'),
          cancel: t('oauthConsent.cancel'),
        }}
      />
    </AuthPage>
  );
}
