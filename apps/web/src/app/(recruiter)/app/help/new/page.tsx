import { requireScreen } from '@/features/shell/services/request.ts';
import { loadProblems } from '@/features/support/services/loadHelp.ts';
import { screenMetadata } from '../../Placeholder.tsx';
import { NewRequestClient } from './NewRequestClient.tsx';

export const generateMetadata = screenMetadata('help');

// Ask for help (AIV-P2-185): every role. Sending is authorised by the server action.
export default async function NewHelpRequestPage() {
  await requireScreen('help');
  return <NewRequestClient problems={await loadProblems()} />;
}
