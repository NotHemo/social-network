// API client wrapper (Phase 1 shared infra - work distribution.md).
//
// Base URL, credentials, and the standard error envelope
// ({"error": {"code","message"}}) are handled here once so every feature
// just calls api.get/post/patch/delete.

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

type ErrorResponse = { error?: { code?: string; message?: string } };

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: "include", // send the session cookie
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!res.ok) {
    let body: ErrorResponse = {};
    try {
      body = await res.json();
    } catch {
      // non-JSON error body - fall through to the generic message below
    }
    throw new ApiError(
      body.error?.code ?? "INTERNAL_ERROR",
      body.error?.message ?? res.statusText,
      res.status
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

// upload posts a single file as multipart/form-data. Deliberately does not
// go through `request` - that function always sets Content-Type: application/json,
// but a multipart body needs the browser to set Content-Type itself
// (with the boundary it generates), so this omits the header entirely
// rather than fighting that default.
async function upload<T>(path: string, file: File): Promise<T> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ApiError(
      "VALIDATION_ERROR",
      `Image must be under 5 MB - this one is ${(file.size / 1024 / 1024).toFixed(1)} MB.`,
      413,
    );
  }

  const form = new FormData();
  form.append("file", file);

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    credentials: "include",
    body: form,
  });

  if (!res.ok) {
    let body: ErrorResponse = {};
    try {
      body = await res.json();
    } catch {
      // non-JSON error body - fall through to the generic message below
    }
    throw new ApiError(
      body.error?.code ?? "INTERNAL_ERROR",
      body.error?.message ?? res.statusText,
      res.status
    );
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: "GET" }),

  post: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  put: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: "PUT",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),

  // kind selects the backend subdirectory/validation bucket - see
  // backend/handlers/uploads.go's allowedUploadKinds.
  upload: (kind: "avatar" | "post" | "comment", file: File) =>
    upload<{ path: string }>(`/api/uploads?kind=${kind}`, file),
};

// Upload paths come back from the backend as root-relative paths
// ("/uploads/avatars/xxx.png") meant to be served from the BACKEND's
// origin, not the frontend's - an <img src="/uploads/..."> would otherwise
// resolve against localhost:3000 and 404. Run every avatar_path/image_path
// through this before handing it to <img>.
export function resolveUploadUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  return `${API_BASE_URL}${path}`;
}
