// Guarded, but only after the redirect that reveals the closed site.
export default async function Page({ searchParams }) {
  if (searchParams) permanentRedirect('/jobs');
  candidateSite();
  return null;
}
