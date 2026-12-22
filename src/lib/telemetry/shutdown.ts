/**
 * Lets the server stop promptly.
 *
 * On SIGTERM or SIGINT, `next start` stops accepting connections and then
 * waits for the open ones to finish before it exits. Every open dashboard
 * holds a live stream that never finishes, so the process used to sit there
 * until systemd gave up after 90 seconds and killed it. The new process could
 * not start until then, so each deploy left the site unable to answer.
 *
 * Ending the live streams on the same signal lets Next finish its own
 * shutdown. Browsers reconnect by themselves (see useTelemetryStream).
 */

export const STOP_SIGNALS = ["SIGTERM", "SIGINT"] as const;

interface SignalSource {
  once(signal: string, listener: () => void): unknown;
}

interface StopOptions {
  /** Where the signals come from. Defaults to the Node process. */
  source?: SignalSource;
  /** Process environment, read for NEXT_MANUAL_SIG_HANDLE. */
  env?: Record<string, string | undefined>;
  log?: (message: string) => void;
}

/**
 * Call `closeStreams` when the process is told to stop. Returns false, and
 * registers nothing, when Next has been told to leave signal handling to the
 * app: a listener here would then be the only one, and Node does not exit on
 * a signal that has a listener.
 */
export function closeStreamsOnStop(
  closeStreams: () => number,
  { source = process, env = process.env, log = console.log }: StopOptions = {}
): boolean {
  if (env.NEXT_MANUAL_SIG_HANDLE) return false;

  for (const signal of STOP_SIGNALS) {
    source.once(signal, () => {
      try {
        const ended = closeStreams();
        log(`[stream] ${signal} received, ended ${ended} live stream(s)`);
      } catch (err) {
        console.error(`[stream] Could not end live streams on ${signal}:`, err);
      }
    });
  }
  return true;
}
