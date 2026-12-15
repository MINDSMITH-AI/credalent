import { Button, Dialog, DialogClose } from '@credalent/ui';
import { ArrowLeft, ArrowRight, CirclePlay } from 'lucide-react';
import type { Selection, Step } from './HowItWorks.tsx';

export type TourLabels = {
  title: string;
  open: string;
  close: string;
  back: string;
  next: string;
  finish: string;
  sample: string;
  counts: string[];
};
export function Tour({
  labels: l,
  selected,
  select,
  steps,
}: Selection & { labels: TourLabels; steps: readonly Step[] }) {
  const step = steps[selected];
  return (
    <Dialog
      title={l.title}
      description={l.sample}
      closeLabel={l.close}
      onOpenChange={(open) => {
        if (open) select(0);
      }}
      trigger={
        <Button size="large">
          <CirclePlay className="text-brand-text" size={20} aria-hidden />
          {l.open}
        </Button>
      }
    >
      <div aria-live="polite" aria-atomic>
        <h3 className="text-section">{step?.title}</h3>
        <p className="mt-2 text-text-2">{step?.caption}</p>
        <div key={selected} className="mk-example my-5 rounded-control bg-bg p-4">
          {step?.example}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button disabled={selected === 0} onClick={() => select(selected - 1)}>
          <ArrowLeft aria-hidden size={16} className="rtl:-scale-x-100" />
          {l.back}
        </Button>
        <span className="text-meta text-text-2">{l.counts[selected]}</span>
        <DialogClose asChild>
          <Button
            variant="primary"
            onClick={(event) => {
              if (selected === steps.length - 1) return;
              event.preventDefault();
              select(selected + 1);
            }}
          >
            {selected === steps.length - 1 ? (
              l.finish
            ) : (
              <>
                {l.next}
                <ArrowRight aria-hidden size={16} className="rtl:-scale-x-100" />
              </>
            )}
          </Button>
        </DialogClose>
      </div>
    </Dialog>
  );
}
