/**
 * "That client" as "that organisation" (AIV-P1-800): the prompts tell the model to write "that client" for every
 * organisation a question may not name, so an employer with no client read as one. Code settles the word, as
 * `britishSpelling` does; "that client library" is software and stays.
 */
// shortcut: a compound not listed here ("that client portal") is reworded too; add its word when a question shows one.
export const clientAsOrganisation = (text: string) =>
  text.replace(
    /\b(that) client\b(?!-|\s+(?:app|application|code|library|sdk|side|component|server|request|team|device|browser|facing)s?\b)/gi,
    '$1 organisation',
  );
