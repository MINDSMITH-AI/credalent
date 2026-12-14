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

/** Privacy, Terms and Contact in every public footer (AIV-P1-334); the pages are AIV-P1-492's. */
export const policyLinks = [
  { key: 'privacy', href: '/privacy' },
  { key: 'terms', href: '/terms' },
  { key: 'contact', href: '/contact' },
] as const;
