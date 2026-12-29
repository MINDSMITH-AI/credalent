import { Chip } from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';

/** Where the reverse-charge wording will go (A-InvoiceRC, A-SubNewRC, A-Countries): the tax adviser has not given it yet. */
export function ReverseChargePlaceholder({ label, text }: { label: string; text: string }) {
  return (
    <p className="flex flex-wrap items-center gap-2 rounded-control border border-dashed border-warn-border p-3 text-body text-text">
      <Chip tone="warn" icon={<TriangleAlert aria-hidden="true" />}>
        {label}
      </Chip>
      {text}
    </p>
  );
}
