import { describe, it, expect, jest } from "@jest/globals";
import { EventEmitter } from "node:events";
import { closeStreamsOnStop, STOP_SIGNALS } from "../shutdown";

function setup(env: Record<string, string | undefined> = {}) {
  const source = new EventEmitter();
  const closeStreams = jest.fn(() => 3);
  const log = jest.fn();
  const armed = closeStreamsOnStop(closeStreams, { source, env, log });
  return { source, closeStreams, log, armed };
}

describe("closeStreamsOnStop", () => {
  it("listens for both stop signals", () => {
    const { source, armed } = setup();

    expect(armed).toBe(true);
    for (const signal of STOP_SIGNALS) {
      expect(source.listenerCount(signal)).toBe(1);
    }
  });

  it.each(STOP_SIGNALS)("ends the live streams on %s and says how many", (signal) => {
    const { source, closeStreams, log } = setup();

    source.emit(signal);

    expect(closeStreams).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(`[stream] ${signal} received, ended 3 live stream(s)`);
  });

  it("acts once per signal, however often it is repeated", () => {
    const { source, closeStreams } = setup();

    source.emit("SIGTERM");
    source.emit("SIGTERM");

    expect(closeStreams).toHaveBeenCalledTimes(1);
  });

  it("registers nothing when Next leaves signal handling to the app", () => {
    const { source, armed } = setup({ NEXT_MANUAL_SIG_HANDLE: "true" });

    expect(armed).toBe(false);
    for (const signal of STOP_SIGNALS) {
      expect(source.listenerCount(signal)).toBe(0);
    }
  });

  it("does not throw into the signal when ending the streams fails", () => {
    const source = new EventEmitter();
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      closeStreamsOnStop(
        () => {
          throw new Error("boom");
        },
        { source, env: {}, log: jest.fn() }
      );

      expect(() => source.emit("SIGINT")).not.toThrow();
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
    }
  });
});
