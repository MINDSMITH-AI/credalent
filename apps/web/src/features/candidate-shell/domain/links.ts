// URLs from docs/01-design/screens.md. Only built pages are linked (AIV-P1-095); Portfolio joins when its ticket
// (AIV-P4) ships.
export const cvCheckHref = '/candidates/cv-check';

export const plansHref = '/candidates/plans';

export const headerLinks = [
  { key: 'jobs', href: '/jobs' },
  { key: 'cvCheck', href: cvCheckHref },
  { key: 'plans', href: plansHref },
] as const;

export const accountLink = { key: 'createAccount', href: '/candidates/signup' } as const;
/** Signed out, before the account link: a returning candidate's way back in (AIV-P1-348 A-03). */
export const signInLink = { key: 'signIn', href: '/candidates/sign-in' } as const;
/** Signed in: a header link and the first item of the account menu. */
export const myApplicationsLink = { key: 'myApplications', href: '/candidates/me' } as const;

// "For recruiters" goes to the marketing site, which is the root page until AIV-P5-E01 builds it.
export const footerLinks = [
  { key: 'jobs', href: '/jobs' },
  { key: 'plans', href: plansHref },
  { key: 'forRecruiters', href: '/' },
] as const;

/** Signed in: the bell (AIV-P2-193). */
export const notificationsHref = '/candidates/me/notifications';

/** A link is current on its own page and the pages under it (`/jobs/[slug]` keeps "Jobs" current). */
export const isCurrent = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
