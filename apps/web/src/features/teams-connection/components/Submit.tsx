import { Button } from '@credalent/ui';
import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

/** A form's button, off while its action runs: a second press would start another trip to Microsoft. */
export function Submit({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {children}
    </Button>
  );
}
