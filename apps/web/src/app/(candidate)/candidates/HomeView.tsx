'use client';
import { useContext } from 'react';
import { CandidateHome, type CandidateHomeProps } from '@/features/candidate-home/components/CandidateHome.tsx';
import { useStepController } from '@/features/marketing-home/index.ts';
import { CandidateSignedIn } from '../CandidateSite.tsx';
export function HomeView({ newJobs }: Pick<CandidateHomeProps, 'newJobs'>) {
  const signedIn = useContext(CandidateSignedIn);
  return <CandidateHome newJobs={newJobs} signedIn={signedIn} {...useStepController()} />;
}
