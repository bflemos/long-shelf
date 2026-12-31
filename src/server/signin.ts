import { randomUUID } from 'node:crypto';
import type { Connector } from '../connectors/types.ts';
import { AuthError, UpstreamError } from '../connectors/http.ts';
import { t } from '../shared/i18n.ts';
import { PLATFORM_LABEL, type Platform, type SignInDto } from '../shared/types.ts';
import type { SignInWindow } from './browser.ts';
import { Invalid } from './library.ts';

interface Options {
  find: (p: Platform) => Connector | undefined;
  connect: (userId: string, platform: Platform, input: Record<string, string>) => Promise<unknown>;
  /** Asked every time, so a browser installed later is found without a restart. */
  available?: () => boolean;
  open: (url: string) => Promise<SignInWindow>;
  every?: number;
  limit?: number;
}

interface Run extends SignInDto { userId: string; stop: boolean; ended: Promise<void> }

/** Lets the user sign in to a store in a browser window and picks up the login from the page it ends on. */
export class SignIn {
  #run?: Run;
  readonly #o: Options;
  constructor(o: Options) { this.#o = o; }

  get available() { return this.#o.available?.() ?? true; }

  status(userId: string): SignInDto | null {
    if (this.#run?.userId !== userId) return null;
    const { id, platform, phase, error } = this.#run;
    return { id, platform, phase, error };
  }

  /** One window at a time: a new sign-in replaces an unfinished one. */
  async start(userId: string, platform: Platform, options: Record<string, string>): Promise<SignInDto> {
    const connector = this.#o.find(platform);
    if (!connector?.browser) throw new Invalid(t('This platform has no sign-in window. Connect by hand instead.'));
    if (!this.available) throw new Invalid(t('The sign-in window needs Chrome or Edge. Install one, or connect by hand instead.'));
    const before = this.#run;
    const run: Run = { id: randomUUID(), userId, platform, phase: 'waiting', error: null, stop: false, ended: Promise.resolve() };
    this.#run = run;
    if (before) before.stop = true;
    run.ended = (before?.ended ?? Promise.resolve()).then(() => this.#watch(run, connector, options)).then(
      (error) => { run.error = error; run.phase = error ? 'failed' : 'done'; },
      (e) => {
        const known = e instanceof AuthError || e instanceof UpstreamError || e instanceof Invalid;
        if (!known) console.error(`${platform} sign-in failed:`, e);
        run.error = known ? e.message : t('The sign-in window stopped working. Try again, or connect by hand.');
        run.phase = 'failed';
      },
    );
    return this.status(userId)!;
  }

  async cancel(userId?: string): Promise<void> {
    const run = this.#run;
    if (!run || (userId && run.userId !== userId)) return;
    run.stop = true;
    await run.ended;
    if (this.#run === run) this.#run = undefined;
  }

  /** Returns why it ended without a login, or null when connected. */
  async #watch(run: Run, { browser, platform }: Connector, options: Record<string, string>): Promise<string | null> {
    const { every = 500, limit = 15 * 60_000 } = this.#o;
    if (run.stop) return t('Cancelled.');
    const window = await this.#o.open(browser!.start);
    let closed: Promise<void> | undefined;
    const close = () => closed ??= window.close();
    try {
      const until = Date.now() + limit;
      let tried = new Set<string>();
      let refused: string | null = null;
      while (Date.now() < until) {
        if (run.stop) return t('Cancelled.');
        const pages = await window.pages();
        if (!pages) return refused ?? t('The window was closed before {store} was connected.', { store: PLATFORM_LABEL[platform] });
        const showing = new Set<string>();
        for (const page of pages) {
          // A page can navigate away while it is read. The next round looks again.
          const found = await browser!.read(page).catch(() => undefined);
          if (!found) continue;
          const key = JSON.stringify([page.url.href, found]);
          showing.add(key);
          if (tried.has(key) || run.stop) continue;
          run.phase = 'connecting';
          if (!browser!.keepOpen) await close();
          try {
            await this.#o.connect(run.userId, platform, { ...options, ...found });
            return null;
          } catch (e) {
            if (!browser!.keepOpen || !(e instanceof AuthError)) throw e;
            refused = e.message;
            run.phase = 'waiting';
          }
        }
        // Only what is still on screen counts as tried: the user may leave to enter a code and come back.
        tried = showing;
        await new Promise((r) => setTimeout(r, every));
      }
      return refused ?? t('The sign-in took too long, so the window was closed. Try again.');
    } finally {
      await close();
    }
  }
}
