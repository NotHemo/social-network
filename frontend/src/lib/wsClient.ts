// WebSocket client wrapper (Phase 1 shared infra — work distribution.md).
//
// Connects to /ws, reconnects with backoff, and lets features subscribe by
// message `type` without knowing about the socket itself. Every message in
// both directions follows the agreed envelope:
//   { "type": "private_message" | "group_message" | "notification"
//           | "typing" | "message_ack" | "ready" | "error", "payload": {} }

export type WSEnvelope<T = unknown> = {
  type: string;
  payload: T;
};

type Handler = (payload: unknown) => void;

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:8080/ws";
const MAX_RECONNECT_DELAY_MS = 30_000;

// The hub closes with this code when the session cookie is missing, expired,
// or was deleted by a logout. It is in the 4000-4999 application range, the
// only range the browser exposes to JavaScript — a pre-upgrade 401 would
// arrive as 1006 and be indistinguishable from a dropped network.
const CLOSE_UNAUTHORIZED = 4401;

class WebSocketClient {
  private socket: WebSocket | null = null;
  private handlers = new Map<string, Set<Handler>>();
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private shouldReconnect = false;
  private authFailureHandler: (() => void) | null = null;
  private reconnectHandlers = new Set<() => void>();
  // Set once the first `ready` arrives, so a reconnect can be told apart from
  // a first connection.
  private hasConnectedBefore = false;

  connect() {
    if (typeof window === "undefined") return;
    // Guard on the pending timer too, not just the socket: `close` nulls the
    // socket before scheduling a retry, so without this a logout/login inside
    // the backoff window opens a second socket and every message arrives twice.
    if (this.socket || this.reconnectTimer) return;
    this.shouldReconnect = true;
    this.open();
  }

  disconnect() {
    this.shouldReconnect = false;
    this.clearReconnectTimer();
    this.socket?.close();
    this.socket = null;
    this.reconnectAttempts = 0;
    this.hasConnectedBefore = false;
  }

  /**
   * Best-effort clean close as the page goes away, so the server drops this
   * tab now instead of at the next ping and nobody keeps seeing you online.
   * Reconnect intent is kept: a page restored from the back/forward cache
   * opens a fresh socket on its own.
   */
  closeForUnload() {
    this.socket?.close();
  }

  /**
   * Queue one message. Returns false when the socket is not open, so the
   * caller can mark an optimistic bubble undelivered instead of the message
   * vanishing silently.
   */
  send(type: string, payload: unknown): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify({ type, payload } satisfies WSEnvelope));
    return true;
  }

  /** Subscribe to messages of a given `type`. Returns an unsubscribe function. */
  subscribe(type: string, handler: Handler): () => void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
    return () => this.handlers.get(type)?.delete(handler);
  }

  /**
   * Called when the hub rejects the session. Retrying cannot help, so the
   * caller should re-check who the current user is.
   */
  onAuthFailure(handler: () => void) {
    this.authFailureHandler = handler;
  }

  /**
   * Called after the socket comes back from a drop. Messages sent while it was
   * down were persisted but never pushed, so views should refetch history.
   */
  onReconnect(handler: () => void): () => void {
    this.reconnectHandlers.add(handler);
    return () => this.reconnectHandlers.delete(handler);
  }

  private open() {
    this.clearReconnectTimer();
    const socket = new WebSocket(WS_URL);
    this.socket = socket;

    socket.addEventListener("message", (event) => {
      let msg: WSEnvelope;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return; // malformed message — ignore rather than crash the client
      }

      // `ready` is the hub confirming the session, which is the real signal
      // that this connection works. Resetting the backoff on `open` instead
      // would reset it before authentication, so a rejected connection would
      // retry every second forever.
      if (msg.type === "ready") {
        this.reconnectAttempts = 0;
        if (this.hasConnectedBefore) {
          this.reconnectHandlers.forEach((handler) => handler());
        }
        this.hasConnectedBefore = true;
      }

      this.handlers.get(msg.type)?.forEach((handler) => handler(msg.payload));
    });

    socket.addEventListener("close", (event) => {
      // A stale socket's close event can fire after a newer one has already
      // taken over `this.socket` (e.g. a fast reconnect racing this event) —
      // without this guard it would null out the live socket out from under
      // the app.
      if (this.socket !== socket) return;
      this.socket = null;

      if (event.code === CLOSE_UNAUTHORIZED) {
        // The session is gone. Reconnecting would just be rejected again.
        this.shouldReconnect = false;
        this.hasConnectedBefore = false;
        this.authFailureHandler?.();
        return;
      }

      if (this.shouldReconnect) this.scheduleReconnect();
    });

    socket.addEventListener("error", () => {
      socket.close();
    });
  }

  private scheduleReconnect() {
    const delay = Math.min(1000 * 2 ** this.reconnectAttempts, MAX_RECONNECT_DELAY_MS);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shouldReconnect) this.open();
    }, delay);
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

// Single shared instance — everything subscribes to the same socket.
export const wsClient = new WebSocketClient();

// Navigating away does not always close an open socket: the old page can
// linger with it, and the server would only notice at the next ping.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => wsClient.closeForUnload());
}
