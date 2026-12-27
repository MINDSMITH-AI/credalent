import { teamGate } from '../teamGate.ts';

// The team list is the owner's and admins' (`member.invite`), decided above its loading state: a recruiter gets a 403.
export default teamGate('member.invite');
