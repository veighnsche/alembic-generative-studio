import { Analytics } from '@vercel/analytics/react';
import { asset } from '../lib/base';
import { isOwnHost } from '../lib/ownHost';

/**
 * Vercel Web Analytics (cookieless page views, no personal data, nothing from your projects).
 * Script and endpoint follow the base path, so when this app is shown inside another site
 * (e.g. /tools/alembic/ via a rewrite) the views count for this project, not the host site.
 * Off on local copies (start.bat) and self-hosted ones.
 */
export function SiteAnalytics() {
  if (isOwnHost()) return null;
  return <Analytics mode="production" scriptSrc={asset('_vercel/insights/script.js')} endpoint={asset('_vercel/insights')} />;
}
