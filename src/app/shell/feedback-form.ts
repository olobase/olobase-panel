import { Component, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';

import { Feedback, PICTURE_MAX, canCapture, capture } from '../core/feedback';

/** The Feedback button at the bottom right, and its form. */
@Component({
  selector: 'ob-feedback',
  template: `
    @if (button()) {
      <button type="button" class="open" (click)="feedback.open.set(true)">
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M4 5h16v11H10l-4 3.5V16H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
        Feedback
      </button>
    }
    <dialog #dialog aria-labelledby="feedback-title" (close)="closed()" (paste)="pasted($event)">
      <div class="head">
        <h2 id="feedback-title">Feedback</h2>
        <button type="button" class="x" (click)="dialog.close()" aria-label="Close">×</button>
      </div>
      @if (sent()) {
        <p role="status">Thank you! Your message was sent.</p>
        <p class="actions"><button type="button" class="primary" (click)="dialog.close()">Close</button></p>
      } @else {
        <p class="muted small">Goes by email to the makers of Olobase, not to the admin of this site.</p>
        <form (submit)="$event.preventDefault(); send(name.value, email.value, message.value, website.value)">
          <label for="fb-name">Name</label>
          <input #name id="fb-name" type="text" autofocus autocomplete="name" maxlength="100" required />
          <label for="fb-email">Email</label>
          <input #email id="fb-email" type="email" autocomplete="email" maxlength="254" required />
          <label for="fb-message">Message</label>
          <textarea #message id="fb-message" rows="5" maxlength="5000" required></textarea>
          <input #website class="trap" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />

          <span class="label">Screenshot <span class="muted">(optional)</span></span>
          @if (preview(); as src) {
            <div class="picture">
              <img [src]="src" alt="The screenshot that will be sent" />
              <button type="button" (click)="setPicture(null)">Remove</button>
            </div>
            <p class="muted small">Check that it shows nothing confidential.</p>
          } @else {
            <div class="choices">
              @if (canCapture) { <button type="button" (click)="take()">Take a screenshot</button> }
              <button type="button" (click)="file.click()">Choose a picture</button>
              <input #file type="file" accept="image/png,image/jpeg,image/webp" hidden (change)="chosen(file)" />
            </div>
          }
          <p class="muted small">Also sent: this page’s address (<code>{{ page() }}</code>), the panel version ({{ feedback.version }}) and your browser’s name.</p>
          @if (error()) {
            <div class="notice error" role="alert">{{ error() }} Your text is still here; you can also write to <a href="mailto:hello@olobase.org">hello&#64;olobase.org</a>.</div>
          }
          <p class="actions"><button type="submit" class="primary" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Send' }}</button></p>
        </form>
      }
    </dialog>
  `,
  styles: `
    .open {
      position: fixed; right: 1rem; bottom: 1rem; z-index: 20; height: 2.2rem; padding: 0 0.9rem 0 0.7rem; gap: 0.4rem;
      display: inline-flex; align-items: center; border: 1px solid var(--line-strong); border-radius: 999px;
      background: var(--surface); color: var(--ink); box-shadow: 0 2px 8px var(--shadow-color);
    }
    .open:hover { background: var(--chip); }
    dialog { width: min(28rem, 92vw); max-height: 90vh; overflow: auto; box-sizing: border-box; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--surface); color: var(--ink); padding: 1rem 1.25rem 1.25rem; }
    dialog::backdrop { background: rgb(0 0 0 / 0.4); }
    .head { display: flex; align-items: center; justify-content: space-between; }
    h2 { margin: 0; border: 0; padding: 0; }
    .x { border: 0; background: none; width: 2rem; height: 2rem; padding: 0; font-size: 1.3rem; color: var(--muted); }
    form input[type='text'], form input[type='email'], textarea { width: 100%; box-sizing: border-box; }
    textarea { resize: vertical; }
    .label { display: block; margin: 0.8rem 0 0.3rem; font-size: 0.9rem; }
    .choices { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .picture { display: flex; align-items: flex-start; gap: 0.75rem; }
    .picture img { max-width: 70%; max-height: 10rem; border: 1px solid var(--line-strong); border-radius: 4px; }
    .small { font-size: 0.85rem; }
    .actions { margin: 1rem 0 0; }
    form input.trap { position: absolute; left: -100vw; width: 1px; }
    @media print { .open { display: none; } }
  `,
})
export class FeedbackForm {
  protected readonly feedback = inject(Feedback);
  /** Shows the button; pages with their own frame open the form from their header. */
  readonly button = input(true);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly canCapture = canCapture();
  protected readonly busy = signal(false);
  protected readonly sent = signal(false);
  protected readonly error = signal('');
  protected readonly page = computed(() => (this.feedback.open() ? this.feedback.page() : ''));
  private readonly picture = signal<Blob | null>(null);
  protected readonly preview = signal('');
  /** The form is hidden for a moment, so it is not in the picture. */
  private taking = false;

  constructor() {
    effect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.feedback.open() && !dialog.open) dialog.showModal();
    });
  }

  protected closed(): void {
    if (this.taking) return;
    this.feedback.open.set(false);
    // What was typed stays until it is sent.
    if (this.sent()) this.sent.set(false);
  }

  protected async take(): Promise<void> {
    const dialog = this.dialog().nativeElement;
    this.taking = true;
    dialog.close();
    try {
      const picture = await capture();
      if (picture) this.setPicture(picture);
    } catch {
      this.error.set('The screenshot could not be taken.');
    } finally {
      dialog.showModal();
      this.taking = false;
    }
  }

  protected chosen(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (file) this.setPicture(file);
  }

  protected pasted(e: ClipboardEvent): void {
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    this.setPicture(file);
  }

  protected setPicture(picture: Blob | null): void {
    this.error.set('');
    if (picture && !['image/png', 'image/jpeg', 'image/webp'].includes(picture.type)) {
      this.error.set('The picture must be a PNG, JPEG or WebP file.');
      return;
    }
    if (picture && picture.size > PICTURE_MAX) {
      this.error.set('The picture is larger than 5 MB.');
      return;
    }
    if (this.preview()) URL.revokeObjectURL(this.preview());
    this.picture.set(picture);
    this.preview.set(picture ? URL.createObjectURL(picture) : '');
  }

  protected async send(name: string, email: string, message: string, website: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.feedback.send({ name, email, message, screenshot: this.picture(), website });
      this.setPicture(null);
      this.sent.set(true);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.busy.set(false);
    }
  }
}
