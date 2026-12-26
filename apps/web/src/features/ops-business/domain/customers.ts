import type { Book } from './book.ts';

export const customersView = (book: Book) => ({ today: book.today });
export type CustomersView = ReturnType<typeof customersView>;
