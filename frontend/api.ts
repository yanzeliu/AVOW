export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export const unavailable = (error: unknown) =>
  !(error instanceof ApiError) || error.status >= 500;
export async function readError(response: Response): Promise<string> {
  if (response.status === 429)
    return "Too many requests. Please wait a moment and try again.";
  if (response.status === 413) return "File is too large for this server.";
  const error = await response.json().catch(() => null);
  if (typeof error?.detail === "string") return error.detail;
  if (Array.isArray(error?.detail))
    return error.detail.map((e: { msg: string }) => e.msg).join("; ");
  return `Server returned ${response.status}`;
}
export const apiUrl = (path: string) => "./api/v1" + path;
export async function api<T>(
  path: string,
  body?: unknown,
  method?: string,
): Promise<T> {
  const response = await fetch(apiUrl(path), {
    method: method ?? (body ? "POST" : "GET"),
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  return response.json();
}
export function download(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
