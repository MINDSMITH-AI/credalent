// What a catalogue draft changes against the latest published version (AIV-P2-049, ADR-013 point 13): the publish
// preview's list and the audit entry's change counts. Pure: no database, no clock.
import type { EntryState } from './catalogue.ts';
import type { EditorCompetency, EditorHint, EditorVersion } from './catalogue-draft.ts';

export type DiffGroup =
  'families' | 'skills' | 'platformCompetencies' | 'jobTypes' | 'regions' | 'packs' | 'competencies' | 'hints';
export type DiffField =
  | 'label'
  | 'family'
  | 'category'
  | 'description'
  | 'aliases'
  | 'links'
  | 'evidence'
  | 'starters'
  | 'defaults'
  | 'codeAnchors'
  | 'order'
  | 'name'
  | 'meaning'
  | 'level1'
  | 'level2'
  | 'level3'
  | 'level4'
  | 'level5'
  | 'indicators'
  | 'negativeIndicators'
  | 'appliesTo'
  | 'core'
  | 'levelNeeded'
  | 'state';

/** One entry's change; `fields` lists an edit's before and after (empty when added or archived). */
export type CatalogueChange = {
  readonly group: DiffGroup;
  readonly kind: 'added' | 'edited' | 'retired';
  /** Stable within the diff: the entry's key, or its pack, region and position. */
  readonly id: string;
  /** The published name (the draft's for an added entry); empty for the job type order. */
  readonly name: string;
  readonly fields: readonly { readonly field: DiffField; readonly before: string; readonly after: string }[];
};

type Values = Partial<Record<DiffField, string>>;

const list = (keys: readonly string[]) => keys.join(', ');
const skill = (c: EditorCompetency | EditorHint): Values => ({
  name: c.name,
  meaning: c.meaning,
  evidence: c.evidence,
  level1: c.levels[1],
  level2: c.levels[2] ?? '',
  level3: c.levels[3],
  level4: c.levels[4] ?? '',
  level5: c.levels[5],
  indicators: list(c.indicators),
  negativeIndicators: list(c.negativeIndicators),
  appliesTo: list(c.appliesTo),
  ...('core' in c && { core: list(c.core) }),
  levelNeeded: String(c.levelNeeded),
});

/** The English labels of `from`'s job types that `other` holds too, in `from`'s order. */
const kept = (from: EditorVersion, other: EditorVersion) =>
  from.jobTypes.filter((t) => other.jobTypes.some((o) => o.key === t.key)).map((t) => t.label.en);

function change(
  group: DiffGroup,
  id: string,
  draft: { state: EntryState; name: string; values: Values },
  before: { state: EntryState; name: string; values: Values } | undefined,
): CatalogueChange[] {
  if (!before) return draft.state === 'archived' ? [] : [{ group, kind: 'added', id, name: draft.name, fields: [] }];
  if (draft.state === 'archived')
    return before.state === 'archived' ? [] : [{ group, kind: 'retired', id, name: before.name, fields: [] }];
  const [was, now] = [
    { ...before.values, state: before.state },
    { ...draft.values, state: draft.state },
  ];
  const fields = (Object.keys(now) as DiffField[]).flatMap((field) => {
    const [b, a] = [was[field] ?? '', now[field] ?? ''];
    return b === a ? [] : [{ field, before: b, after: a }];
  });
  return fields.length ? [{ group, kind: 'edited', id, name: before.name, fields }] : [];
}

/**
 * Every change of `draft` against `published`, grouped by job types, regions (AIV-P2-059), packs, competencies and regional hints, each in the
 * draft's order. English texts only (the editor edits nothing else). An entry new in the draft and removed again is
 * not in either version, so it is not a change.
 */
export function catalogueDiff(published: EditorVersion, draft: EditorVersion): CatalogueChange[] {
  const jobTypes = draft.jobTypes.flatMap((t) => {
    const before = published.jobTypes.find((b) => b.key === t.key);
    const values = (j: typeof t): Values => ({
      label: j.label.en,
      family: j.family ?? '',
      evidence: j.evidence.en,
      starters: list(j.starterCompetencies),
      defaults: list(j.defaults.map((d) => `${d.competency} ${d.weightPercent}% level ${d.levelNeeded} ${d.type}`)),
      // AIV-P1-190: "Test automation design: 1 a; b. 3 c. 5 d." per anchored starter.
      codeAnchors: Object.entries(j.codeAnchors)
        .map(([name, a]) => `${name}: 1 ${a[1].join('; ')}. 3 ${a[3].join('; ')}. 5 ${a[5].join('; ')}.`)
        .join(' '),
    });
    return change(
      'jobTypes',
      t.key,
      { state: t.state, name: t.label.en, values: values(t) },
      before && { state: before.state, name: before.label.en, values: values(before) },
    );
  });
  // A new job type's place is part of adding it; a reorder of published ones is one change of the Add a job order.
  const [orderBefore, orderAfter] = [list(kept(published, draft)), list(kept(draft, published))];
  const order: CatalogueChange[] =
    orderBefore === orderAfter
      ? []
      : [
          {
            group: 'jobTypes',
            kind: 'edited',
            id: 'order',
            name: '',
            fields: [{ field: 'order', before: orderBefore, after: orderAfter }],
          },
        ];

  const families = draft.families.flatMap((f) => {
    const before = published.families.find((b) => b.key === f.key);
    return change(
      'families',
      f.key,
      { state: f.state, name: f.label.en, values: { label: f.label.en } },
      before && { state: before.state, name: before.label.en, values: { label: before.label.en } },
    );
  });

  const regions = draft.regions.flatMap((r) => {
    const before = published.regions.find((b) => b.key === r.key);
    return change(
      'regions',
      r.key,
      { state: r.state, name: r.label.en, values: { label: r.label.en } },
      before && { state: before.state, name: before.label.en, values: { label: before.label.en } },
    );
  });

  const packs: CatalogueChange[] = [];
  const competencies: CatalogueChange[] = [];
  const hints: CatalogueChange[] = [];
  for (const pack of draft.packs) {
    const before = published.packs.find((p) => p.key === pack.key);
    packs.push(
      ...change(
        'packs',
        pack.key,
        { state: pack.state, name: pack.label.en, values: { label: pack.label.en } },
        before && { state: before.state, name: before.label.en, values: { label: before.label.en } },
      ),
    );
    for (const c of pack.competencies) {
      const b = before?.competencies.find((x) => x.position === c.position);
      competencies.push(
        ...change(
          'competencies',
          `${pack.key}:${c.position}`,
          { state: c.state, name: c.name, values: skill(c) },
          b && { state: b.state, name: b.name, values: skill(b) },
        ),
      );
    }
    for (const h of pack.hints) {
      const b = before?.hints.find((x) => x.region === h.region && x.position === h.position);
      hints.push(
        ...change(
          'hints',
          `${pack.key}:${h.region}:${h.position}`,
          { state: h.state, name: h.name, values: skill(h) },
          b && { state: b.state, name: b.name, values: skill(b) },
        ),
      );
    }
  }
  const skills = draft.skills.flatMap((k) => {
    const before = published.skills.find((b) => b.key === k.key);
    const values = (x: typeof k): Values => ({
      name: x.name,
      category: x.category,
      description: x.description,
      level1: x.levels[1],
      level2: x.levels[2],
      level3: x.levels[3],
      level4: x.levels[4],
      level5: x.levels[5],
      aliases: list(x.aliases.map((a) => (a.context ? `${a.alias} (${a.context})` : a.alias))),
      links: list(x.links.map((l) => `${l.packKey ?? 'starter'}/${l.competency}: ${l.role} ${l.importance}`)),
    });
    return change(
      'skills',
      k.key,
      { state: k.state, name: k.name, values: values(k) },
      before && { state: before.state, name: before.name, values: values(before) },
    );
  });

  const platformCompetencies = draft.competencies.flatMap((c) => {
    const before = published.competencies.find((b) => b.key === c.key);
    const values = (x: typeof c): Values => ({
      name: x.name,
      meaning: x.meaning,
      evidence: x.evidence,
      level1: x.levels[1],
      level2: x.levels[2],
      level3: x.levels[3],
      level4: x.levels[4],
      level5: x.levels[5],
      indicators: list(x.indicators),
      negativeIndicators: list(x.negativeIndicators),
    });
    return change(
      'platformCompetencies',
      c.key,
      { state: c.state, name: c.name, values: values(c) },
      before && { state: before.state, name: before.name, values: values(before) },
    );
  });

  return [
    ...families,
    ...platformCompetencies,
    ...skills,
    ...jobTypes,
    ...order,
    ...regions,
    ...packs,
    ...competencies,
    ...hints,
  ];
}

/** How many entries the diff adds, edits and retires: the `catalogue.published` audit entry's counts. */
export const diffCounts = (changes: readonly CatalogueChange[]) => ({
  added: changes.filter((c) => c.kind === 'added').length,
  edited: changes.filter((c) => c.kind === 'edited').length,
  retired: changes.filter((c) => c.kind === 'retired').length,
});
