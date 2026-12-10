import { AuthorshipChecks } from '@/features/evidence/components/AuthorshipChecks.tsx';
import { EvidenceMatrix } from '@/features/job-evidence/components/EvidenceMatrix.tsx';

export default function EvidenceLoading() {
  return (
    <>
      <EvidenceMatrix view={{ status: 'loading' }} />
      <AuthorshipChecks view={{ status: 'loading' }} />
    </>
  );
}
