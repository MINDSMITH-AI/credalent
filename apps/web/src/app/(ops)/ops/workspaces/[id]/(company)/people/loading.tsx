import { CompanyPeople } from '@/features/ops/components/CompanyPeople.tsx';

// Shown inside the layouts, which have already checked the policy; it holds no name or email: a skeleton of the table.
export default function CompanyPeopleLoading() {
  return <CompanyPeople state={{ loading: true }} />;
}
