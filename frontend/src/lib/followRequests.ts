"use client";

// Follow requests can be answered in two places, the feed's Follow requests
// panel and the notification bell. Each announces the requester it answered,
// so the other drops that card too instead of showing a stale request.

const listeners = new Set<(requesterID: number) => void>();

export function announceFollowRequestHandled(requesterID: number) {
  listeners.forEach((listener) => listener(requesterID));
}

export function onFollowRequestHandled(listener: (requesterID: number) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
