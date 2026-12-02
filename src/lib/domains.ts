export const MAIN_SITE_URL = 'https://stratadex.site';
export const APP_SITE_URL = 'https://app.stratadex.site';

export function isAppSubdomain(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'app.stratadex.site' || host.startsWith('app.');
}

export function isMainProdDomain(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'stratadex.site' || host === 'www.stratadex.site';
}

/**
 * Resolves an `/app/...` studio path for links on the public marketing site.
 * On `stratadex.site`, points directly to `https://app.stratadex.site/...`.
 * On localhost or preview deployments, keeps relative `/app/...` routing.
 */
export function resolveAppHref(appPath = '/app'): string {
  const normalized = appPath.startsWith('/app') ? appPath : `/app${appPath.startsWith('/') ? appPath : `/${appPath}`}`;
  if (isMainProdDomain()) {
    const subPath = normalized.replace(/^\/app/, '') || '/';
    return `${APP_SITE_URL}${subPath}`;
  }
  return normalized;
}
