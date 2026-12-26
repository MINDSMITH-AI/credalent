import type { Book } from './book.ts';

export const whatIfView = (book: Book) => ({ today: book.today });
export type WhatIfView = ReturnType<typeof whatIfView>;
