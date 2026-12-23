/** Runs one task at a time, in the order they were handed in. */
export type SerialQueue = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * A promise chain that never interleaves two tasks. `browser.storage` has no
 * compare-and-set, so a read-then-write of one key is atomic only against
 * writers that share its queue (docs/pitfalls.md, entry 10). It orders tasks
 * within ONE context: a page and the worker each hold their own.
 */
export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return async (task) => {
    const run = tail.then(async () => task());
    // A failed task must not wedge every later one behind a rejected tail; the
    // caller still sees the rejection through `run`.
    tail = run.catch(() => null);
    return run;
  };
}
