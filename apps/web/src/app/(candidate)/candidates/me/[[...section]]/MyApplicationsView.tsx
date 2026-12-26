'use client';

import { DeleteAccount } from '@/features/candidate-account/components/DeleteAccount.tsx';
import { useDeleteAccountController } from '@/features/candidate-account/hooks/useDeleteAccountController.ts';
import {
  MyApplications,
  type MyApplicationsProps,
} from '@/features/candidate-applications/components/MyApplications.tsx';
import { PlusSummary } from '@/features/candidate-plus/components/PlusSummary.tsx';
import type { MyPlan } from '@/features/candidate-plus/domain/plan.ts';
import { useManagePlusController } from '@/features/candidate-plus/hooks/useManagePlusController.ts';
import { useWithdrawController } from '@/features/candidate-applications/hooks/useWithdrawController.ts';

// The client boundary: the components read their copy from the candidate layout's IntlProvider; the controllers hold
// the withdraw and delete dialogs (AIV-P3-014).
export function MyApplicationsView({
  plan,
  ...props
}: Omit<MyApplicationsProps, 'withdraw' | 'plus'> & { plan: MyPlan | null }) {
  const manage = useManagePlusController();
  const withdraw = useWithdrawController();
  const deletion = useDeleteAccountController();
  return (
    <div className="flex flex-col gap-7">
      <MyApplications {...props} withdraw={withdraw} plus={plan && <PlusSummary plan={plan} model={manage} />} />
      <DeleteAccount model={deletion} />
    </div>
  );
}
