// Read by the page on the server only: the list of public providers is the workspaces module's (ADR-003).
import { companyDomain } from '@credalent/workspaces';

const EXAMPLE_HOST = /^example\.(?:com|org|net)$|\.example$/;

/**
 * The company to pre-fill from the sign-in email (AIV-P1-165): the domain's own name, capitalised ("ap@meridian.ae" ->
 * "Meridian"), and nothing for a personal or example mail host, where the domain says nothing about the company.
 */
export function companyFromEmail(email: string): string {
  const domain = companyDomain(email) ?? '';
  const [name = ''] = domain.split('.');
  return EXAMPLE_HOST.test(domain) ? '' : name.charAt(0).toUpperCase() + name.slice(1);
}
