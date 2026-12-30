import type { Messages } from '@credalent/i18n';

// AIV-P5-006: the candidate site hands the browser only its own strings. The whole catalogue (about 320 kB, mostly the
// recruiter app's) was serialised into every public page and hydrated, which held /jobs at the Total Blocking Time
// budget. clientMessages.test.ts fails when the site's code uses a namespace missing here.
export const CLIENT_NAMESPACES = [
  'access',
  'app',
  'arrivals',
  'applicationDates',
  'applicationFacts',
  'branding',
  'candidate',
  'cvCheck',
  'errors',
  'evidenceRequests',
  'files',
  'forms',
  'home',
  'members',
  'pageTitles',
  'pager',
  'portal',
  'proficiency',
  'publicShell',
  'shell',
  'theme',
] as const satisfies readonly (keyof Messages)[];

export const clientMessages = (messages: Messages) =>
  Object.fromEntries(CLIENT_NAMESPACES.map((namespace) => [namespace, messages[namespace]])) as Pick<
    Messages,
    (typeof CLIENT_NAMESPACES)[number]
  >;
