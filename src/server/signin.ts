import { randomUUID } from 'node:crypto';
import type { Connector, ControlledSignIn, OrdinarySignIn } from '../connectors/types.ts';
import { AuthError, UpstreamError } from '../connectors/http.ts';
import { t } from '../shared/i18n.ts';
import { PLATFORM_LABEL, type Platform, type SignInDto } from '../shared/types.ts';
import type { OrdinaryWindow, SignInWindow } from './browser.ts';
import { Invalid } from './library.ts';

interface Options {
  find: (p: Platform) => Connector | undefined;
  connect: (userId: string, platform: Platform, input: Record<string, string>) => Promise<unknown>;
  /** Asked every time, so a browser installed later is found without a restart. */
  available?: () => boolean;
  open: (url: string) => Promise<SignInWindow>;
  openOrdinary: (url: string) => OrdinaryWindow;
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
    run.ended = (before?.ended ?? Promise.resolve()).then(() => this.#signIn(run, connector, options)).then(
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
  async #signIn(run: Run, { browser, platform }: Connector, options: Record<string, string>): Promise<string | null> {
    if (run.stop) return t('Cancelled.');
    const connect = (found: Record<string, string>) => this.#o.connect(run.userId, platform, { ...options, ...found });
    return 'readCookies' in browser! ? this.#afterwards(run, browser, connect) : this.#watch(run, browser!, connect);
  }

  /** Waits until the user closes an ordinary window, then looks for the login it left. */
  async #afterwards(run: Run, browser: OrdinarySignIn, connect: (found: Record<string, string>) => Promise<unknown>): Promise<string | null> {
    const { every = 500, limit = 15 * 60_000 } = this.#o;
    const window = this.#o.openOrdinary(browser.start);
    try {
      const until = Date.now() + limit;
      while (!window.closed()) {
        if (run.stop) return t('Cancelled.');
        if (Date.now() >= until) return t('The sign-in took too long, so the window was closed. Try again.');
        await new Promise((r) => setTimeout(r, every));
      }
      run.phase = 'connecting';
      const found = browser.readCookies(await window.cookies(browser.start));
      if (!found) return t('No {store} login was found. Sign in until you see your library, then close the window.', { store: PLATFORM_LABEL[run.platform] });
      if (run.stop) return t('Cancelled.');
      await connect(found);
      return null;
    } finally {
      await window.close();
    }
  }

  async #watch(run: Run, browser: ControlledSignIn, connect: (found: Record<string, string>) => Promise<unknown>): Promise<string | null> {
    const { every = 500, limit = 15 * 60_000 } = this.#o;
    const window = await this.#o.open(browser.start);
    let closed: Promise<void> | undefined;
    const close = () => closed ??= window.close();
    try {
      const until = Date.now() + limit;
      while (Date.now() < until) {
        if (run.stop) return t('Cancelled.');
        const pages = await window.pages();
        if (!pages) return t('The window was closed before {store} was connected.', { store: PLATFORM_LABEL[run.platform] });
        for (const page of pages) {
          // A page can navigate away while it is read. The next round looks again.
          const found = await browser.read(page).catch(() => undefined);
          if (!found || run.stop) continue;
          run.phase = 'connecting';
          await close();
          await connect(found);
          return null;
        }
        await new Promise((r) => setTimeout(r, every));
      }
      return t('The sign-in took too long, so the window was closed. Try again.');
    } finally {
      await close();
    }
  }
}
