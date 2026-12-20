import { MatchList } from '@/features/ranking/components/MatchList.tsx';

export default function AddFromCandidatesLoading() {
  return <MatchList state={{ status: 'loading' }} />;
}
