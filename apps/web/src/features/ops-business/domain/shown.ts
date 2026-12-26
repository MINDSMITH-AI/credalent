// Which rows a page counts, from its address (`?real=1`), and what its frame says about them. Pure.
import { z } from 'zod';
import { hasExamples, onlyReal, type Book } from './book.ts';

export const BUSINESS_PAGES = {
  home: '/ops/business',
  sales: '/ops/business/sales',
  profit: '/ops/business/profit',
  customers: '/ops/business/customers',
  people: '/ops/business/how-people-come',
  support: '/ops/business/support',
  whatIf: '/ops/business/what-if',
  report: '/ops/business/report',
  pilot: '/ops/business/pilot',
} as const;
export type BusinessPage = keyof typeof BUSINESS_PAGES;
const OWNER_PAGES: readonly BusinessPage[] = ['profit', 'whatIf'];
const PILOT_PAGES: readonly BusinessPage[] = ['people', 'support', 'pilot'];

/** The tabs this reader may open; the server refuses the others anyway. */
export const tabsFor = ({ pilot, money }: Pick<Book, 'pilot' | 'money'>): BusinessPage[] =>
  (Object.keys(BUSINESS_PAGES) as BusinessPage[]).filter((page) =>
    pilot ? PILOT_PAGES.includes(page) : money || !OWNER_PAGES.includes(page),
  );

const paramsSchema = z.object({ real: z.literal('1').optional().catch(undefined) });

export function shownBook(book: Book, params: unknown) {
  const real = paramsSchema.parse(params).real === '1';
  return { book: real ? onlyReal(book) : book, tabs: tabsFor(book), real, examples: hasExamples(book) };
}
