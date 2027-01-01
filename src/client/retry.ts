const TRIES = 3;
const PAUSE_MS = 700;

/** Calls it until it works, a few times; then its last error is thrown. */
export async function retry<T>(attempt: () => Promise<T>, tries = TRIES, pauseMs = PAUSE_MS): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await attempt();
    } catch (err) {
      if (n >= tries) throw err;
      console.warn(`Attempt ${n} of ${tries} failed`, err);
      await new Promise((resolve) => setTimeout(resolve, pauseMs * n));
    }
  }
}

/** Runs the steps side by side; `report` gets how many percent of them are done, starting with 0. */
export async function track<T extends readonly Promise<unknown>[]>(steps: T, report: (percent: number) => void): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  let done = 0;
  report(0);
  for (const step of steps) {
    step.then(
      () => report(Math.floor((100 * ++done) / steps.length)),
      () => {}, // thrown below
    );
  }
  return Promise.all(steps);
}
