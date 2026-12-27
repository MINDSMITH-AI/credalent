import { teamGate } from './teamGate.ts';

// Team and Roles are for the owner, admins and recruiters (`team.roles`, the widest of the pages under it): a hiring
// owner and an interviewer get the 403 here. The list and "Add people" ask for `member.invite` in their own layouts.
export default teamGate('team.roles');
