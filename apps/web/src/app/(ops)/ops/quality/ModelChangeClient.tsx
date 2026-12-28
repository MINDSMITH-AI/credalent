'use client';

import { AddModelChange, CorrectModelChange } from '@/features/ops/components/ModelChangeForms.tsx';
import { ModelChangeLog } from '@/features/ops/components/ModelChangeLog.tsx';
import { useModelChangeController } from '@/features/ops/hooks/useModelChangeController.ts';
import { useModelCorrectionController } from '@/features/ops/hooks/useModelCorrectionController.ts';
import type { ModelChange } from '@credalent/ops';

export function ModelChangeClient({
  entries,
  released,
  canWrite,
}: {
  entries: ModelChange[];
  released: readonly string[];
  canWrite: boolean;
}) {
  const view = useModelChangeController();
  return (
    <ModelChangeLog
      entries={entries}
      page={view.page}
      onPage={view.onPage}
      added={view.added}
      {...(canWrite && {
        add: <AddModelChange view={view} released={released} />,
        renderCorrect: (entry) => <CorrectionClient key={entry.id} entry={entry} />,
      })}
    />
  );
}

function CorrectionClient({ entry }: { entry: ModelChange }) {
  return <CorrectModelChange entry={entry} view={useModelCorrectionController(entry)} />;
}
