import type { Book } from './book.ts';

export const supportFiguresView = (book: Book) => ({ today: book.today });
export type SupportFiguresView = ReturnType<typeof supportFiguresView>;
