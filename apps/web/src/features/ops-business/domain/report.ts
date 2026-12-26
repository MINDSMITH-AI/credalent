import type { Book } from './book.ts';

export const reportView = (book: Book) => ({ today: book.today });
export type ReportView = ReturnType<typeof reportView>;
