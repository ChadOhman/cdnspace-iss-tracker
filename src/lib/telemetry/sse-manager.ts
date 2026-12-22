const SHARED_ENCODER = new TextEncoder();
const KEEPALIVE_BYTES = SHARED_ENCODER.encode(":keepalive\n\n");

interface SseClient {
  controller: ReadableStreamDefaultController;
}

/** Close a stream, ignoring one the client has already closed or errored. */
function endStream(controller: ReadableStreamDefaultController): void {
  try {
    controller.close();
  } catch {
    // Already closed.
  }
}

export class SseManager {
  private clients = new Set<SseClient>();
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  addClient(controller: ReadableStreamDefaultController): () => void {
    if (this.closed) {
      // The server is stopping: end this stream at once instead of holding
      // the connection open. The browser reconnects to the next process.
      endStream(controller);
      return () => {};
    }
    const client: SseClient = { controller };
    this.clients.add(client);
    this.ensureKeepalive();

    return () => {
      this.clients.delete(client);
      if (this.clients.size === 0 && this.keepaliveTimer !== null) {
        clearInterval(this.keepaliveTimer);
        this.keepaliveTimer = null;
      }
    };
  }

  broadcast(event: string, data: unknown): void {
    const encoded = SHARED_ENCODER.encode(SseManager.encodeEvent(event, data));
    const failed: SseClient[] = [];

    for (const client of this.clients) {
      try {
        client.controller.enqueue(encoded);
      } catch {
        failed.push(client);
      }
    }

    for (const client of failed) {
      this.clients.delete(client);
    }

    if (this.clients.size === 0 && this.keepaliveTimer !== null) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }

  /**
   * End every open stream and refuse new ones. Called when the server is
   * told to stop: Next waits for open connections to finish before it exits,
   * and a live stream never finishes on its own. Returns how many were ended.
   */
  closeAll(): number {
    this.closed = true;
    const count = this.clients.size;
    for (const client of this.clients) {
      endStream(client.controller);
    }
    this.clients.clear();
    if (this.keepaliveTimer !== null) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    return count;
  }

  static encodeEvent(event: string, data: unknown): string {
    return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  }

  static encodeKeepAlive(): Uint8Array {
    return KEEPALIVE_BYTES;
  }

  private ensureKeepalive(): void {
    if (this.keepaliveTimer !== null) return;

    this.keepaliveTimer = setInterval(() => {
      const failed: SseClient[] = [];

      for (const client of this.clients) {
        try {
          client.controller.enqueue(KEEPALIVE_BYTES);
        } catch {
          failed.push(client);
        }
      }

      for (const client of failed) {
        this.clients.delete(client);
      }

      if (this.clients.size === 0 && this.keepaliveTimer !== null) {
        clearInterval(this.keepaliveTimer);
        this.keepaliveTimer = null;
      }
    }, 30_000);
  }
}
