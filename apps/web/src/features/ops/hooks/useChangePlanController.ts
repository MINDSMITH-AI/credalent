import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { ChangePlanView, ChangeWhen, PlanChangePreview, PlanOption, PlanRefusal } from '../domain/account.ts';
import { reasonReady } from '../domain/workspaces.ts';
import { confirmWorkspacePlanChange, previewWorkspacePlanChange } from '../services/account.ts';

export type CurrentPlan = { workspaceId: string; planId: string; members: number; renewsOn: string };

/**
 * "Change plan or seats" (AIV-P5-057): the choice, the server's preview of it, then the confirm with a reason. Editing
 * the choice drops the preview, so what is confirmed is what was shown; nothing is written before Confirm.
 */
export function useChangePlanController(current: CurrentPlan, plans: PlanOption[]): ChangePlanView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [planId, setPlanId] = useState(current.planId);
  const [members, setMembers] = useState(String(current.members));
  const [when, setWhen] = useState<ChangeWhen>('renewal');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<PlanChangePreview | null>(null);
  const [refusal, setRefusal] = useState<PlanRefusal | null>(null);
  const [requestKey, setRequestKey] = useState('');
  const [done, setDone] = useState(false);
  const [previewing, startPreview] = useTransition();
  const edit = <T>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      setPreview(null);
      setRefusal(null);
    };
  };
  const fields = { workspaceId: current.workspaceId, planId, members: Number(members), when };

  return {
    plans,
    renewsOn: current.renewsOn,
    open,
    onOpenChange: (next) => {
      setOpen(next);
      if (!next) return;
      setPlanId(current.planId);
      setMembers(String(current.members));
      setWhen('renewal');
      setReason('');
      setPreview(null);
      setRefusal(null);
      setDone(false);
      setRequestKey(crypto.randomUUID());
    },
    planId,
    onPlanChange: edit(setPlanId),
    members,
    onMembersChange: edit(setMembers),
    when,
    onWhenChange: edit(setWhen),
    previewing,
    onPreview: () =>
      startPreview(async () => {
        if (!Number.isInteger(fields.members)) return setRefusal({ error: 'members_invalid' });
        const result = await previewWorkspacePlanChange(fields);
        setPreview(result.ok ? result.value : null);
        setRefusal(result.ok ? null : result);
      }),
    preview,
    refusal,
    reason,
    onReasonChange: setReason,
    canConfirm: preview !== null && reasonReady(reason),
    onConfirm: async () => {
      if (!preview) return false;
      const result = await confirmWorkspacePlanChange({ ...fields, requestKey, basedOn: preview.basedOn, reason });
      if (!result.ok) {
        setRefusal(result);
        setPreview(null);
        return false;
      }
      setOpen(false);
      setDone(true);
      router.refresh();
      return true;
    },
    done,
  };
}
