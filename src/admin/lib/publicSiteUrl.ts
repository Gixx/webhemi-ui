export type PublicSiteHostCandidate = {
  id: number;
  host: string;
  siteId: number | null;
  surface: string;
  verification: string;
  enabled: boolean;
  protected?: boolean;
};

/**
 * Public site-surface host for a site: enabled + verified, prefer www.*,
 * then the protected primary, then lowest id.
 */
export function pickPublicSiteHost(
  hosts: PublicSiteHostCandidate[],
  siteId: number,
): PublicSiteHostCandidate | null {
  const candidates = hosts.filter(
    (host) =>
      host.siteId === siteId &&
      host.surface === 'site' &&
      host.enabled &&
      host.verification === 'verified',
  );
  if (candidates.length === 0) {
    return null;
  }
  const www = candidates.find((host) => host.host.startsWith('www.'));
  if (www) {
    return www;
  }
  const protectedHost = candidates.find((host) => host.protected);
  if (protectedHost) {
    return protectedHost;
  }
  return [...candidates].sort((a, b) => a.id - b.id)[0] ?? null;
}

/** Same scheme and port as the current admin page, on the site hostname. */
export function publicSiteHref(
  host: string,
  location: Pick<Location, 'protocol' | 'port'> = window.location,
): string {
  const hostname = host.trim().toLowerCase();
  const defaultPort = location.protocol === 'https:' ? '443' : '80';
  const portSuffix =
    location.port && location.port !== defaultPort ? `:${location.port}` : '';
  return `${location.protocol}//${hostname}${portSuffix}/`;
}
