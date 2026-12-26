// What a read of a synthetic CV got right, as counts only (AIV-P1-756). Pure.
import { CV_ROLE_LIMIT, isSkillMention, type CvClaim } from '../../src/domain/cv.ts';
import { HOW_MANY, type Case, type Kind } from './cases.ts';

export type Tally = { found: number; missed: number; wrong: number };
export type Field = 'name' | 'roles' | 'dates' | 'skills';
export const FIELDS: Field[] = ['name', 'roles', 'dates', 'skills'];

const plain = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\p{Cf}\s]+/gu, ' ')
    .trim();

/** The parts of the CV its text does not hold after the part before them: its order is the order it was written in. */
export function outOfOrder(c: Case, text: string): string[] {
  const read = plain(text);
  let from = 0;
  return [c.name, ...c.roles.flatMap((r) => [r.title, r.dates, ...r.lines]), ...c.skills].filter((part) => {
    const at = read.indexOf(plain(part), from);
    if (at >= 0) from = at + plain(part).length;
    return at < 0;
  });
}

const compare = (expected: string[], got: string[]): Tally => {
  const left = got.map(plain);
  let found = 0;
  for (const value of expected.map(plain)) {
    const at = left.indexOf(value);
    if (at >= 0) {
      left.splice(at, 1);
      found++;
    }
  }
  return { found, missed: expected.length - found, wrong: left.length };
};

/** A stored role's title and dates; dates left on the role's own line stay in its excerpt (cv.ts `cvClaims`). */
function titleAndDates(c: Case, role: CvClaim): { title: string; dates: string | null } {
  const line = plain(role.excerpt);
  const inLine = c.roles.map((r) => plain(r.dates)).find((dates) => line.includes(dates));
  if (!inLine) return { title: line, dates: role.dateExcerpt ?? null };
  return {
    title: line.replace(inLine, '').replace(/^[\s,|()·-]+|[\s,|()·-]+$/g, ''),
    dates: role.dateExcerpt ?? inLine,
  };
}

/** The stored claims of one read against the CV it was made from. Dates count only with the role they belong to. */
export function scoreClaims(c: Case, name: string | null, claims: CvClaim[]): Record<Field, Tally> {
  const roles = claims.filter((claim) => claim.limit === CV_ROLE_LIMIT).map((role) => titleAndDates(c, role));
  return {
    name: compare([c.name], name ? [name] : []),
    roles: compare(
      c.roles.map((r) => r.title),
      roles.map((r) => r.title),
    ),
    dates: compare(
      c.roles.map((r) => `${r.title} ${r.dates}`),
      roles.flatMap((r) => (r.dates ? [`${r.title} ${r.dates}`] : [])),
    ),
    skills: compare(
      c.skills,
      claims.filter(isSkillMention).map((s) => s.excerpt),
    ),
  };
}

const KINDS = Object.keys(HOW_MANY) as Kind[];
/** One line for each kind; a kind with no file says so, never a figure. */
export const perKind = <T extends { case: Case }>(rows: T[], line: (rows: T[]) => string): string[] =>
  KINDS.map((kind) => {
    const own = rows.filter((r) => r.case.kind === kind);
    return `${kind.padEnd(12)} ${own.length ? `${String(own.length).padStart(3)} files · ${line(own)}` : 'not measured'}`;
  });
