import { teamGate } from '../teamGate.ts';

// "Add people" is the owner's and admins' (`member.invite`): a recruiter gets a 403 before the form's data is read.
export default teamGate('member.invite');
