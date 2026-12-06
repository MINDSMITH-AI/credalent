import { forbidden } from 'next/navigation';

// Where a refused workspace switch lands (AIV-P1-298): the 403 page with HTTP 403, at a path that names no workspace.
export default function NoAccess() {
  forbidden();
}
