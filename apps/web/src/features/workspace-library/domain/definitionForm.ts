import {
  definitionInputSchema,
  type DefinitionInput,
  type DefinitionKind,
  type DefinitionMode,
  type Levels,
  type LibraryDefinition,
  type SkillCategory,
} from '@credalent/jobs';
import type { LeaveGuard, Refusal } from './outcome.ts';

// A definition's page form (AIV-P1-559, DESIGN.md Forms): the values as typed, what the server is sent, and what to fix
// first. Pure: no React, no I/O (ADR-003).

/** What a definition is, fixed once saved: the form never changes it. */
export type DefinitionIdentity = {
  /** The stored definition's id; absent while adding. */
  id?: string;
  kind: DefinitionKind;
  mode: DefinitionMode;
  /** A platform competency's pack, '' otherwise. */
  packKey: string;
};

/** What the platform says, to start an override from (and to tell what the workspace changed). */
export type PlatformValues = {
  description: string;
  levels: Levels;
  indicators: readonly string[];
  negativeIndicators: readonly string[];
  aliases: readonly string[];
};

export type DefinitionValues = {
  name: string;
  key: string;
  category: SkillCategory | '';
  description: string;
  levels: string[];
  indicators: string[];
  negativeIndicators: string[];
  aliases: string[];
};

const five = (levels: readonly (string | null)[]) => Array.from({ length: 5 }, (_, i) => levels[i] ?? '');

/**
 * The values a form opens with. An override starts from the platform's own text, so the person edits it in place and
 * what they leave alone stays the platform's; an extension starts empty, since it only adds; a stored definition opens
 * as saved.
 */
export function initialValues(
  identity: DefinitionIdentity,
  name: string,
  key: string,
  stored: LibraryDefinition | null,
  platform: PlatformValues | null,
  category: SkillCategory | null,
): DefinitionValues {
  const base = { name, key, category: category ?? ('' as const) };
  if (stored) {
    const from = identity.mode === 'overrides' ? platform : null;
    return {
      ...base,
      description: stored.description ?? from?.description ?? '',
      levels: five(stored.levels.map((l, i) => l ?? from?.levels[i] ?? null)),
      indicators: [...(stored.indicators ?? from?.indicators ?? [])],
      negativeIndicators: [...(stored.negativeIndicators ?? from?.negativeIndicators ?? [])],
      aliases: [...(stored.aliases ?? from?.aliases ?? [])],
    };
  }
  const own = identity.mode === 'overrides' ? platform : null;
  return {
    ...base,
    description: own?.description ?? '',
    levels: five(own?.levels ?? []),
    indicators: [...(own?.indicators ?? [])],
    negativeIndicators: [...(own?.negativeIndicators ?? [])],
    aliases: [...(own?.aliases ?? [])],
  };
}

/** What the page form shows and calls: the controller's view (`useDefinitionFormController`). */
export type DefinitionFormView = {
  formRef: { current: HTMLFormElement | null };
  values: DefinitionValues;
  shown: Problems;
  refusal: Refusal | null;
  pending: boolean;
  dirty: boolean;
  guard: LeaveGuard;
  onChange: (patch: Partial<DefinitionValues>) => void;
  onBlur: (field: keyof Problems) => void;
  onCancel: () => void;
  onSubmit: () => Promise<void>;
};

export const isDirty = (initial: DefinitionValues, values: DefinitionValues) =>
  JSON.stringify(initial) !== JSON.stringify(values);

const same = (a: string, b: string) => a.trim() === b.trim();
const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => same(x, b[i] ?? ''));
const clean = (list: readonly string[]) => list.map((v) => v.trim()).filter(Boolean);

/**
 * What the server is sent. An override sends only what the person changed from the platform's text: a field left as it
 * was is "not set", so the platform's value keeps standing (and keeps changing with the catalogue). A list that differs
 * is sent whole, so removing a platform negative indicator is a shorter list, which the server refuses.
 */
export function toInput(
  identity: DefinitionIdentity,
  values: DefinitionValues,
  platform: PlatformValues | null,
): DefinitionInput {
  const against = identity.mode === 'overrides' ? platform : null;
  const text = (value: string, platformValue: string | undefined) =>
    value.trim() && !(against && same(value, platformValue ?? '')) ? value.trim() : null;
  const list = (value: readonly string[], platformValue: readonly string[] | undefined) => {
    const kept = clean(value);
    if (against) return sameList(kept, clean(platformValue ?? [])) ? null : kept;
    return identity.mode === 'new' || kept.length > 0 ? kept : null;
  };
  const skill = identity.kind === 'skill';
  return {
    ...(identity.id && { id: identity.id }),
    kind: identity.kind,
    mode: identity.mode,
    packKey: identity.packKey,
    key: values.key.trim(),
    name: values.name.trim(),
    category: identity.mode === 'new' && skill && values.category ? values.category : null,
    description: text(values.description, platform?.description),
    levels: values.levels.map((l, i) => text(l, platform?.levels[i] ?? undefined)),
    indicators: skill ? null : list(values.indicators, platform?.indicators),
    negativeIndicators: skill ? null : list(values.negativeIndicators, platform?.negativeIndicators),
    aliases: skill ? list(values.aliases, platform?.aliases) : null,
  };
}

/** The form's fields that have a problem, found by the server's own schema so the two cannot drift. */
export type Problems = Partial<Record<'name' | 'key' | 'category' | 'description' | 'levels', true>>;

const PROBLEM_FIELDS = ['name', 'key', 'category', 'description', 'levels'] as const;

export function check(input: DefinitionInput): Problems {
  const result = definitionInputSchema.safeParse(input);
  if (result.success) return {};
  const found: Problems = {};
  for (const issue of result.error.issues) {
    const field = PROBLEM_FIELDS.find((f) => f === issue.path[0]);
    if (field) found[field] = true;
  }
  return found;
}

/** Where the library page is, and the page of one definition. */
export const LIBRARY_HREF = '/app/settings/library';
export const definitionHref = (id: string) => `${LIBRARY_HREF}/definition/${id}`;
export const newDefinitionHref = (kind: DefinitionKind) => `${LIBRARY_HREF}/definition/new?kind=${kind}`;
export const platformDefinitionHref = (
  kind: DefinitionKind,
  mode: 'extends' | 'overrides',
  packKey: string,
  key: string,
) => `${LIBRARY_HREF}/definition/new?${new URLSearchParams({ kind, mode, pack: packKey, key })}`;
export const templateHref = (id: string) => `${LIBRARY_HREF}/templates/${id}`;

/** What a definition page opens with. */
export type OpenedForm = {
  identity: DefinitionIdentity;
  initial: DefinitionValues;
  platform: PlatformValues | null;
  stored: boolean;
  title: string;
};

/**
 * The form for a stored definition (`view.definition`), for the platform entry an override or an extension names, or, with
 * no view, for a new private definition of `kind`. The platform's own values come from the view, so a form never reads
 * another source.
 */
export function openForm(
  view: {
    ref: { kind: DefinitionKind; packKey: string; key: string };
    name: string;
    definition: LibraryDefinition | null;
    platform: (PlatformValues & { category: SkillCategory | null }) | null;
  } | null,
  start: { kind: DefinitionKind; mode: DefinitionMode },
): OpenedForm {
  if (!view) {
    const identity: DefinitionIdentity = { kind: start.kind, mode: 'new', packKey: '' };
    return {
      identity,
      initial: initialValues(identity, '', '', null, null, null),
      platform: null,
      stored: false,
      title: '',
    };
  }
  const { definition, platform } = view;
  const identity: DefinitionIdentity = {
    ...(definition && { id: definition.id }),
    kind: view.ref.kind,
    mode: definition?.mode ?? start.mode,
    packKey: view.ref.packKey,
  };
  const values = platform && {
    description: platform.description,
    levels: platform.levels,
    indicators: platform.indicators,
    negativeIndicators: platform.negativeIndicators,
    aliases: platform.aliases,
  };
  return {
    identity,
    initial: initialValues(
      identity,
      view.name,
      view.ref.key,
      definition,
      values,
      definition?.category ?? platform?.category ?? null,
    ),
    platform: values,
    stored: definition !== null,
    title: view.name,
  };
}
