// Copy for the status screens.
//
// The codes mirror backend/httpx.statusForCode, so a failed request and the
// screen that reports it name the same thing. Statuses the backend never
// returns are here too (405, 503) because the browser can still land on one
// before any handler runs.

export type StatusCopy = {
  code: string;
  title: string;
  detail: string;
};

const STATUS_COPY: Record<number, StatusCopy> = {
  400: {
    code: "VALIDATION_ERROR",
    title: "Malformed request",
    detail: "The server could not read that request. Check what was submitted and try again.",
  },
  401: {
    code: "UNAUTHORIZED",
    title: "Session expired",
    detail: "Your session is no longer valid. Sign in again to pick up where you left off.",
  },
  403: {
    code: "FORBIDDEN",
    title: "Access denied",
    detail: "This account cannot open that. It may be private, or limited to followers.",
  },
  404: {
    code: "NOT_FOUND",
    title: "Nothing at this address",
    detail: "The page, profile, or post you asked for does not exist or it was deleted.",
  },
  405: {
    code: "METHOD_NOT_ALLOWED",
    title: "Method not allowed",
    detail: "This address exists, but it does not accept that kind of request.",
  },
  409: {
    code: "CONFLICT",
    title: "Already on record",
    detail: "That action collides with something that already exists.",
  },
  413: {
    code: "PAYLOAD_TOO_LARGE",
    title: "File too large",
    detail: "Uploads are capped at 5 MB. Try a smaller image.",
  },
  429: {
    code: "RATE_LIMITED",
    title: "Too many requests",
    detail: "You have been rate limited. Wait a moment before trying that again.",
  },
  500: {
    code: "INTERNAL_ERROR",
    title: "System fault",
    detail: "Something broke on the server. Trying again may be enough.",
  },
  503: {
    code: "SERVICE_UNAVAILABLE",
    title: "Server unreachable",
    detail: "The backend is not responding. It may be restarting give it a moment.",
  },
};

export function statusCopy(status: number): StatusCopy {
  const known = STATUS_COPY[status];
  if (known) return known;

  return status >= 500
    ? {
        code: "INTERNAL_ERROR",
        title: "System fault",
        detail: "Something broke on the server. Trying again may be enough.",
      }
    : {
        code: "REQUEST_REJECTED",
        title: "Request rejected",
        detail: "The server refused that request and did not say why.",
      };
}
