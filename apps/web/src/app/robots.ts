import type { MetadataRoute } from 'next';
import { robotsFor } from '@/features/seo/domain/robots.ts';
import { siteOrigin } from '@/server/seo';

// The origin is read per request: the build has no environment of the deployment.
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return robotsFor(siteOrigin());
}
