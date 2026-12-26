import { notFound } from 'next/navigation';
import { platformOperator } from '@/server/operator';

// An address under /ops that no page owns: handed to the console's own not-found page (AIV-P1-346). The console layout
// checks the operator list first, so a non-operator reads the 403 page and never learns which paths exist.
export default async function Missing() {
  await platformOperator('console.open');
  notFound();
}
