import { MembersTable } from '@/features/members/components/MembersTable.tsx';
import { TeamHeader } from '../TeamHeader.tsx';

// The list's alone (Roles and Add people have none). It holds no name or email: the header and a skeleton of the table.
export default function TeamLoading() {
  return (
    <>
      <TeamHeader current="people" />
      <MembersTable state={{ loading: true }} />
    </>
  );
}
