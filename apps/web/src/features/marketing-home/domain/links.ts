// Where the website's calls to action go. Section anchors are the ids of the sections below the hero.
export const links = {
  signUp: '/signup',
  signIn: '/sign-in',
  product: '/app',
  candidates: '/candidates',
  howItWorks: '#how-it-works',
  roles: '#roles',
  trust: '#why-trust-it',
} as const;

/**
 * Privacy, Terms and Contact in every public footer (AIV-P1-334). shortcut: the pages arrive with AIV-P1-241 (/privacy)
 * and the terms and contact tickets; until then these links are the pages' future addresses.
 */
export const policyLinks = [
  { key: 'privacy', href: '/privacy' },
  { key: 'terms', href: '/terms' },
  { key: 'contact', href: '/contact' },
] as const;
