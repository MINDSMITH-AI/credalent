import type { Metadata } from 'next';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { SignInLink } from '@/features/status-page/components/SignInLink.tsx';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import { switcherOptions } from '@/features/shell/domain/shell.ts';
import { workspaceGate } from '@/features/shell/services/request.ts';
import { switchWorkspace } from '@/features/shell/services/switchWorkspace.ts';
import { signOut } from '@/features/sign-in/services/signOut.ts';
import { getSessionUserId } from '@/server/auth';
import { consoleRefusal } from '@/server/operator';
import { currentMembership, getWorkspaces } from '@/server/workspace';

export async function generateMetadata(): Promise<Metadata> {
  // The root layout's template does not apply to its own segment, so this page brands its title itself.
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: { absolute: t('shell.titleTemplate').replace('%s', t('pageTitles.noAccess')) } };
}

// What `forbidden()` renders, with HTTP 403: the request context refused the workspace, role or job (AIV-P0-010), or
// the workspace takes no new work: suspended (AIV-P2-037), waiting for approval or not approved (AIV-P2-039).
// A signed-in recruiter gets a way forward; anyone else is not told to ask a workspace admin (AIV-P1-346).
export default async function Forbidden() {
  const [gate, t, userId, refusal] = await Promise.all([
    workspaceGate(),
    getTranslations(defaultLocale, defaultTimeZone),
    getSessionUserId().catch(() => null),
    consoleRefusal().catch(() => null),
  ]);
  const member = userId ? await currentMembership().catch(() => null) : null;
  const mine = userId
    ? await getWorkspaces()
        .listMyWorkspaces(userId)
        .catch(() => [])
    : [];
  // Offered only with more than one membership, as the top bar's switcher is.
  const others = (switcherOptions(member?.workspaceId ?? '', mine) ?? []).filter(({ current }) => !current);
  return (
    <StatusPage
      code="403"
      title={gate?.title ?? t('access.forbiddenTitle')}
      body={
        gate?.body ??
        (refusal === 'google' ? t('access.consoleNeedsMfa') : t(member ? 'access.forbidden' : 'access.forbiddenGuest'))
      }
    >
      {!userId && <SignInLink label={t('access.signIn')} />}
      {userId && (
        <Link href="/app" className={buttonClassName('primary')}>
          {t('access.backToDesk')}
        </Link>
      )}
      {others.length > 0 && (
        <details className="w-full">
          <summary className={`${buttonClassName('secondary')} cursor-pointer`}>{t('access.switchWorkspace')}</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {others.map(({ id, name }) => (
              <li key={id}>
                <form action={switchWorkspace.bind(null, id)}>
                  <button type="submit" className={buttonClassName('secondary')}>
                    {name}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
      {userId && (
        <form action={signOut}>
          <button type="submit" className={buttonClassName('secondary')}>
            {t('access.signOut')}
          </button>
        </form>
      )}
    </StatusPage>
  );
}
