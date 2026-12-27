import { teamGate } from '../teamGate.ts';

// "Add many at once" is the owner's and admins' (`member.invite`): a recruiter gets a 403 before the list is read.
export default teamGate('member.invite');
