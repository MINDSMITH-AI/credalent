'use client';

import { DeleteAccount } from '@/features/candidate-account/components/DeleteAccount.tsx';
import { useDeleteAccountController } from '@/features/candidate-account/hooks/useDeleteAccountController.ts';
import {
  MyApplications,
  type MyApplicationsProps,
} from '@/features/candidate-applications/components/MyApplications.tsx';
import { useWithdrawController } from '@/features/candidate-applications/hooks/useWithdrawController.ts';

// The client boundary: the components read their copy from the candidate layout's IntlProvider; the controllers hold
// the withdraw and delete dialogs (AIV-P3-014).
export function MyApplicationsView(props: Omit<MyApplicationsProps, 'withdraw'>) {
  const withdraw = useWithdrawController();
  const deletion = useDeleteAccountController();
  return (
    <div className="flex flex-col gap-7">
      <MyApplications {...props} withdraw={withdraw} />
      <DeleteAccount model={deletion} />
    </div>
  );
}
