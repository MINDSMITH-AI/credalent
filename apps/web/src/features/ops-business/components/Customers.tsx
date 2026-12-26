'use client';

import type { CustomersView } from '../domain/customers.ts';

export function Customers({ view }: { view: CustomersView }) {
  return <p>{view.today}</p>;
}
