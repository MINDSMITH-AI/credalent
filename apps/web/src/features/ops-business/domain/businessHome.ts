import type { Book } from './book.ts';

export const businessHomeView = (book: Book) => ({ today: book.today });
export type BusinessHomeView = ReturnType<typeof businessHomeView>;
