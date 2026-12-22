/**
 * Wraps a refresh so only one run happens at a time; calls made during a run fold into one more run.
 * Results therefore land in the order they were asked for. The job reports its own errors; a throw is ignored.
 */
export function coalesce(job: () => Promise<unknown>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        try {
          await job();
        } catch {
          // the job shows its own error
        }
      } while (again);
      running = null;
    })();
    return running;
  };
}
