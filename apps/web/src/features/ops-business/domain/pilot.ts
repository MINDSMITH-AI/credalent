import type { Book } from './book.ts';

export const pilotView = (book: Book) => ({ today: book.today });
export type PilotView = ReturnType<typeof pilotView>;
