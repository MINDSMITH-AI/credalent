import { MembersTable } from '@/features/members/components/MembersTable.tsx';
import { TeamHeader } from './TeamHeader.tsx';

// Shown before the page has authorised anyone, so it holds no name or email: the header and a skeleton of the table.
export default function TeamLoading() {
  return (
    <>
      <TeamHeader current="people" />
      <MembersTable state={{ loading: true }} />
    </>
  );
}
