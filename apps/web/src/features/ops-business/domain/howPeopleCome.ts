import type { Book } from './book.ts';

export const howPeopleComeView = (book: Book) => ({ today: book.today });
export type HowPeopleComeView = ReturnType<typeof howPeopleComeView>;
