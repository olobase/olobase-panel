import { Location } from '@angular/common';
import { inject } from '@angular/core';
import { NavigationError } from '@angular/router';

const KEY = 'olobase-panel-reloaded';
/** A second failure within this time is not cured by loading the page again. */
const PAUSE_MS = 30_000;

/** Whether a part of the panel could not be loaded (Chrome, Firefox and Safari word it differently). */
export function isMissingPart(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|importing a module script failed/i.test(error.message)
  );
}

/** Whether to load the page again now; remembers the time, so that it never happens in a loop. */
export function mayReload(store: Pick<Storage, 'getItem' | 'setItem'>, now: number): boolean {
  if (now - Number(store.getItem(KEY) ?? 0) < PAUSE_MS) return false;
  store.setItem(KEY, String(now));
  return true;
}

/**
 * After an update of the panel, a tab opened before it asks for files that are gone.
 * Opening the wanted page from the server brings the new version.
 */
export function reloadStalePage(event: NavigationError): void {
  const url = inject(Location).prepareExternalUrl(event.url);
  if (isMissingPart(event.error) && mayReload(sessionStorage, Date.now())) location.assign(url);
}
