// The website's repeated items, in order; each key names its title and body in packages/i18n.

/** `home.values.<key>.title` and `.body`: what a team gets, as three short columns (R-Website). */
export const valueKeys = ['criteria', 'sources', 'interview'] as const;

/** `home.how.steps.<key>.title` and `.caption`. */
export const howSteps = ['define', 'collect', 'score', 'decide'] as const;

/** `home.trust.principles.<key>.title` and `.body`. */
export const trustPrinciples = ['human', 'claims', 'cites', 'clients', 'numbers'] as const;
