import { teamGate } from '../teamGate.ts';

// One person's page is the owner's and admins' (`member.invite`): anyone else gets a 403 before anything is read.
export default teamGate('member.invite');
