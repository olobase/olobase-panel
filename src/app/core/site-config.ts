/**
 * Settings of the installation the panel is served by, from `config.json`
 * next to index.html. The Docker image writes it at start from
 * `OLOBASE_API_URL`; in development the file is absent and defaults apply.
 * A server chosen in Settings (kept in the browser) still wins.
 */
export interface SiteConfig {
  /** The Olobase API the panel talks to by default. */
  server: string;
}

const defaults: SiteConfig = { server: 'http://localhost:8080' };
let current: SiteConfig = defaults;

export async function loadSiteConfig(): Promise<void> {
  try {
    const res = await fetch('config.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const json = (await res.json()) as Partial<SiteConfig>;
    if (typeof json.server === 'string' && json.server.trim()) {
      current = { ...defaults, server: json.server.trim().replace(/\/+$/, '') };
    }
  } catch {
    // No config.json (development) or not JSON: keep the defaults.
  }
}

export function siteConfig(): SiteConfig {
  return current;
}
