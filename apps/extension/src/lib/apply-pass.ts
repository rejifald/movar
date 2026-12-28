/**
 * The lifetime of an apply pass: whether one may start, must wait or is out of
 * date, and whether a dropped one runs again.
 *
 * A pass waits on other code while it runs (text detection, chunk loading,
 * classification), and the page or the user can move on meanwhile. So the pass
 * gets `isCurrent`, and must ask it after every such wait, before it navigates,
 * clicks, touches the loop guard or hides anything. A pass that finds itself out
 * of date just returns: the follow-up is arranged here, not by the pass or by
 * whoever overtook it.
 *
 * No DOM and no module state, so the protocol is tested without a page. What a
 * listener resets besides the pass ("Show everything", the loop guard) differs
 * per event on purpose and stays with the listener.
 */
import type { MovarSettings } from '@movar/settings';

/** Whether the pass this was handed to may still act on the page. Stays usable
 *  after the pass has returned, for work it left on a timer. */
export type IsCurrent = () => boolean;

/** One pass over the page. Resolves to true when it navigated away. */
export type ApplyPassBody = (settings: MovarSettings, isCurrent: IsCurrent) => Promise<boolean>;

export interface ApplyPass {
  /** Run a pass. While another one runs, the request waits for it instead (the
   *  latest request wins) and this resolves to false. Does nothing while
   *  standing down. */
  run(settings: MovarSettings): Promise<boolean>;
  /** The page or the settings moved on: whatever is running is out of date, and
   *  a new pass follows it. Pass the new settings when they are what changed, or
   *  null when they leave nothing to do, so that nothing follows. Starts nothing
   *  when no pass is running. */
  supersede(latest?: MovarSettings | null): void;
  /** Stop: whatever is running is out of date, and nothing runs until
   *  {@link resume}. Returns false when it was standing down already. */
  standDown(): boolean;
  /** End a stand-down and run a pass, or none when `settings` is null, not even
   *  one that was waiting. Does nothing when not standing down. */
  resume(settings: MovarSettings | null): void;
}

export function createApplyPass(body: ApplyPassBody): ApplyPass {
  let isStandingDown = false;
  /** Settings of the pass in flight. One at a time: a page mutation asks for a
   *  pass 150 ms later, which a slow detection easily outlasts. */
  let running: MovarSettings | null = null;
  /** Settings for the pass to run once the one in flight has returned. */
  let followUp: MovarSettings | null = null;
  /** Goes up whenever the passes started so far become out of date. */
  let epoch = 0;

  async function run(settings: MovarSettings): Promise<boolean> {
    if (isStandingDown) return false;
    if (running) {
      followUp = settings;
      return false;
    }
    running = settings;
    const startedIn = epoch;
    try {
      return await body(settings, () => epoch === startedIn);
    } finally {
      running = null;
      const next = followUp;
      followUp = null;
      if (next) void run(next);
    }
  }

  return {
    run,
    supersede(latest) {
      epoch += 1;
      if (latest === null) followUp = null;
      else if (running) followUp = latest ?? followUp ?? running;
    },
    standDown() {
      const wasWorking = !isStandingDown;
      isStandingDown = true;
      epoch += 1;
      return wasWorking;
    },
    resume(settings) {
      if (!isStandingDown) return;
      isStandingDown = false;
      if (settings) void run(settings);
      else followUp = null;
    },
  };
}
