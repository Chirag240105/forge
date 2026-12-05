export const API_URL = (import.meta.env.VITE_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
const TOKEN_KEY = "forge.token";

export const session = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  set(token: string) { localStorage.setItem(TOKEN_KEY, token); },
  clear() { localStorage.removeItem(TOKEN_KEY); },
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("x-correlation-id", crypto.randomUUID());
  if (session.token) headers.set("authorization", `Bearer ${session.token}`);
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1${path}`, { ...init, headers });
  } catch {
    throw new ApiError(`Cannot reach the Forge API at ${API_URL}. Is it running?`, 0);
  }
  if (res.ok) return res;
  const body = await res.json().catch(() => null);
  const error = body?.error;
  const details = Array.isArray(error?.details)
    ? ` (${error.details.map((d: { path: string; message: string }) => `${d.path}: ${d.message}`).join(", ")})`
    : "";
  if (res.status === 401 && !path.startsWith("/auth/login")) {
    session.clear();
    window.location.assign("/login");
  }
  throw new ApiError((error?.message ?? `Request failed (${res.status})`) + details, res.status, error?.code);
}

export const get = <T>(path: string): Promise<T> => request(path).then((r) => r.json() as Promise<T>);

export const post = <T>(path: string, body?: unknown): Promise<T> =>
  request(path, {
    method: "POST",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then((r) => r.json() as Promise<T>);

export const del = <T>(path: string): Promise<T> => request(path, { method: "DELETE" }).then((r) => r.json() as Promise<T>);

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const downloadJson = (name: string, data: unknown) =>
  saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), name);

/** The PDF route needs the Bearer header, so a plain link cannot be used. */
export async function downloadReport(reportId: string, version: number) {
  saveBlob(await (await request(`/reports/${reportId}/pdf`)).blob(), `forge-report-v${version}.pdf`);
}

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
};

export interface UploadResult { processingStatus: string; warnings?: string[]; error?: string; pageCount?: number }

/** Presigned upload: ask the API for a slot, PUT straight to storage, then confirm. */
export async function uploadDocument(
  projectId: string,
  file: File,
  meta: { documentType: string; packageId?: string; vendorId?: string },
): Promise<UploadResult> {
  const mimeType = MIME[file.name.split(".").pop()?.toLowerCase() ?? ""];
  if (!mimeType) throw new ApiError("Use a PDF, DOCX, XLSX, CSV or TXT file.", 400);
  const slot = await post<{ documentId: string; documentVersionId: string; uploadUrl: string }>(
    `/projects/${projectId}/documents/upload-url`,
    { fileName: file.name, mimeType, sizeBytes: file.size, ...meta },
  );
  const put = await fetch(slot.uploadUrl, { method: "PUT", headers: { "content-type": mimeType }, body: file }).catch(() => null);
  if (!put?.ok) {
    throw new ApiError(
      put ? `Storage rejected the upload (${put.status}).` : "Storage upload was blocked. Check the bucket CORS rule.",
      put?.status ?? 0,
    );
  }
  return post<UploadResult>(`/documents/${slot.documentId}/complete-upload`, { documentVersionId: slot.documentVersionId });
}
