import type { Library, LibraryEntry, RoleTemplate } from '@credalent/jobs';
import { z } from 'zod';
import { LIBRARY_HREF } from './definitionForm.ts';

// The library's lists, searched and paged on the server (AIV-P1-788): about 490 entries, 10 rows a list.

export const LIBRARY_PAGE_SIZE = 10;
export const SEARCH_MAX = 100;

const pageNumber = z.coerce.number().int().min(1).catch(1);
const query = z.object({
  q: z.string().trim().max(SEARCH_MAX).catch(''),
  skills: pageNumber,
  competencies: pageNumber,
  templates: pageNumber,
});
/** What the URL holds: the search and each list's page, from 1. A bad value is the first page or no search. */
export type LibraryQuery = z.infer<typeof query>;
export type LibraryList = 'skills' | 'competencies' | 'templates';
export const parseLibraryQuery = (params: Record<string, string | string[] | undefined>): LibraryQuery =>
  query.parse(params);

/** One page of a list; `page` is from 0, as the Pager takes it. */
export type Paged<T> = { rows: T[]; total: number; page: number; pages: number };

function paged<T>(all: readonly T[], asked: number): Paged<T> {
  const pages = Math.max(1, Math.ceil(all.length / LIBRARY_PAGE_SIZE));
  const page = Math.min(asked, pages) - 1;
  return { rows: all.slice(page * LIBRARY_PAGE_SIZE, (page + 1) * LIBRARY_PAGE_SIZE), total: all.length, page, pages };
}

export type LibraryPages = Pick<Library, 'catalogueVersion' | 'revision' | 'policy'> & {
  query: LibraryQuery;
  skills: Paged<LibraryEntry>;
  competencies: Paged<LibraryEntry>;
  templates: Paged<RoleTemplate>;
};

/** The page of each list the URL asks for, of what the search finds; the workspace's own entries come first. */
export function libraryPages(library: Library, asked: LibraryQuery): LibraryPages {
  const text = asked.q.toLowerCase();
  const found = (...words: readonly string[]) => words.some((word) => word.toLowerCase().includes(text));
  const entries = (all: readonly LibraryEntry[]) =>
    all
      .filter((e) => found(e.name, ...e.definition.aliases))
      .toSorted((a, b) => Number(a.definitionId === null) - Number(b.definitionId === null));
  return {
    catalogueVersion: library.catalogueVersion,
    revision: library.revision,
    policy: library.policy,
    query: asked,
    skills: paged(entries(library.skills), asked.skills),
    competencies: paged(entries(library.competencies), asked.competencies),
    templates: paged(
      library.templates.filter((t) => found(t.name)),
      asked.templates,
    ),
  };
}

/** Another page (from 0) of one list, keeping the search and the other lists' pages. */
export function libraryHref(asked: LibraryQuery, list: LibraryList, page: number): string {
  const next = { ...asked, [list]: page + 1 };
  const params = new URLSearchParams({
    ...(next.q && { q: next.q }),
    ...Object.fromEntries(
      (['skills', 'competencies', 'templates'] as const).flatMap((l) => (next[l] > 1 ? [[l, String(next[l])]] : [])),
    ),
  });
  return params.size ? `${LIBRARY_HREF}?${params}` : LIBRARY_HREF;
}
