export type PeopleViewName = 'live' | 'all';

/** The open view from `?view=`: only "all" is named; anything else is today's live view. */
export const parseView = (value: string | string[] | null | undefined): PeopleViewName =>
  value === 'all' ? 'all' : 'live';
