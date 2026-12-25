'use client';

import type { ComponentProps } from 'react';
import { ConfirmChange } from '@/features/mcp-confirm/components/ConfirmChange.tsx';
import type { ConfirmView } from '@/features/mcp-confirm/domain/confirm.ts';
import { useConfirmController } from '@/features/mcp-confirm/hooks/useConfirmController.ts';

type ConfirmClientProps = { id: string; loaded: ConfirmView } & Pick<ComponentProps<typeof ConfirmChange>, 'labels'>;

export function ConfirmClient({ id, loaded, labels }: ConfirmClientProps) {
  const { message, ...page } = useConfirmController(id, loaded);
  return <ConfirmChange {...page} messageRef={message} labels={labels} />;
}
