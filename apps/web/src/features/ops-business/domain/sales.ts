import type { Book } from './book.ts';

export const salesView = (book: Book) => ({ today: book.today });
export type SalesView = ReturnType<typeof salesView>;
