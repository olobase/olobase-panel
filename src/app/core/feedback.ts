import { Injectable, signal } from '@angular/core';

import { version } from '../../../package.json';
import { siteConfig } from './site-config';

/** Largest picture the feedback service takes. */
export const PICTURE_MAX = 5 * 1024 * 1024;

export interface FeedbackMessage {
  name: string;
  email: string;
  message: string;
  screenshot: Blob | null;
  /** Hidden from people; the service drops messages that have it. */
  website: string;
}

/** Sends feedback to the Olobase project, not to the installation's own server. */
@Injectable({ providedIn: 'root' })
export class Feedback {
  readonly url = siteConfig().feedback;
  /** The form is open. */
  readonly open = signal(false);
  readonly version = version;

  /** Without the query: a search or a SPARQL query may say more than people want to share. */
  page(): string {
    return location.pathname;
  }

  /** Throws an `Error` with a text for people. */
  async send(m: FeedbackMessage): Promise<void> {
    const form = new FormData();
    for (const key of ['name', 'email', 'message', 'website'] as const) form.append(key, m[key]);
    form.append('page', this.page());
    form.append('version', this.version);
    if (m.screenshot) form.append('screenshot', m.screenshot, 'screenshot');
    let res: Response;
    try {
      res = await fetch(this.url, { method: 'POST', body: form, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(60_000) });
    } catch {
      throw new Error('The feedback service cannot be reached.');
    }
    if (res.ok) return;
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? 'The message could not be sent.');
  }
}

/** Whether the browser can take a picture of the page (only on https and localhost). */
export function canCapture(): boolean {
  return typeof navigator.mediaDevices?.getDisplayMedia === 'function';
}

/** A picture of what the person chooses in the browser's own dialog; `null` if they cancel. */
export async function capture(): Promise<Blob | null> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions);
  } catch {
    return null;
  }
  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    // The browser's dialog fades out first.
    await new Promise((r) => setTimeout(r, 400));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    const blob = (type: string, quality?: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
    const png = await blob('image/png');
    return png && png.size > PICTURE_MAX ? blob('image/jpeg', 0.85) : png;
  } finally {
    for (const t of stream.getTracks()) t.stop();
  }
}
