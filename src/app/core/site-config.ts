/**
 * Settings of the installation the panel is served by, from `config.json`
 * next to index.html. The Docker image writes it at start from environment
 * variables; in development the file is absent and defaults apply.
 * A server chosen in Settings (kept in the browser) still wins.
 */
export interface SiteConfig {
  /** The Olobase API the panel talks to by default. */
  server: string;
  /**
   * Map tiles for the coordinate picker (`{z}/{x}/{y}` URL template), or
   * empty when maps are switched off. Tiles load only when a map is opened.
   */
  mapTiles: string;
  mapAttribution: string;
  /** Where the Feedback button sends messages, or empty when it is switched off. */
  feedback: string;
}

const defaults: SiteConfig = {
  server: 'http://localhost:8080',
  mapTiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  mapAttribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  feedback: 'https://feedback.olobase.org',
};
let current: SiteConfig = defaults;

export async function loadSiteConfig(): Promise<void> {
  try {
    const res = await fetch('config.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const json = (await res.json()) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : undefined);
    const server = str(json['server']);
    const tiles = str(json['map_tiles']);
    const attribution = str(json['map_attribution']);
    const feedback = str(json['feedback']);
    current = {
      server: server ? server.replace(/\/+$/, '') : defaults.server,
      mapTiles: tiles === undefined || tiles === '' ? defaults.mapTiles : tiles === 'off' ? '' : tiles,
      mapAttribution: attribution || (tiles && tiles !== 'off' ? '' : defaults.mapAttribution),
      feedback: feedback === 'off' ? '' : feedback || defaults.feedback,
    };
  } catch {
    // No config.json (development) or not JSON: keep the defaults.
  }
}

export function siteConfig(): SiteConfig {
  return current;
}
