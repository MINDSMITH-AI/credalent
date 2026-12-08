import { readFileSync } from 'node:fs';

// The copy lint (AIV-P1-352, docs/01-design/glossary.md): banned synonyms and straight quotes in the message catalogue.
export type Banned = { word: string; use: string };
export type Allowed = { key: string; word: string; reason: string };

const flatten = (o: object, prefix = ''): [string, string][] =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'string' ? [[prefix + k, v] as [string, string]] : flatten(v as object, `${prefix}${k}.`),
  );

// What is not copy: rich-text tags with their attributes, ICU doubled apostrophes and quoting ('{' and '}').
const copyOf = (value: string) => value.replace(/<[^>]*>/g, '').replace(/''|'[{}]'?/g, '');

export function lintCopy(messages: object, banned: Banned[], allowed: Allowed[] = []) {
  const errors: string[] = [];
  const notes: string[] = [];
  for (const [key, value] of flatten(messages)) {
    const text = copyOf(value);
    if (/['"]/.test(text)) errors.push(`${key}: straight quote or apostrophe, use ’ or “ ”`);
    for (const { word, use } of banned) {
      if (!new RegExp(`\\b${word}\\b`, 'i').test(text)) continue;
      const allow = allowed.find((a) => a.key === key && a.word === word);
      if (allow) notes.push(`${key}: "${word}" allowed, ${allow.reason}`);
      else errors.push(`${key}: "${word}" is banned, say "${use}"`);
    }
  }
  return { errors, notes };
}

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

if (import.meta.main) {
  const { errors, notes } = lintCopy(read('../messages/en.json'), read('./bannedWords.json'), read('./copyAllow.json'));
  for (const line of notes) process.stdout.write(`${line}\n`);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
}
