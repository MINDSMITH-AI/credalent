import type { Book } from './book.ts';

export const profitView = (book: Book) => ({ today: book.today });
export type ProfitView = ReturnType<typeof profitView>;
