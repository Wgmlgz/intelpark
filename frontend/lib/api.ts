import useSWR from "swr";

export type Mode = "live" | "demo";
export type Account = { mode: Mode; configured: boolean };
export type Preview = { snapshot_url?: string; live_url?: string; expires_at?: number };
export type Gate = {
  id: string;
  name: string;
  property_id: string;
  property_name: string;
  phone?: string;
  phone_display?: string;
  phone_e164?: string;
  preview?: Preview;
};
export type Property = { id: number | string; name: string; balance?: number | string; addPassNote?: string; carNumberPassAllowed?: number | string };
export type Camera = { id: string; name?: string; property_name?: string; has_snapshot: boolean; has_video: boolean };
export type Pass = { id: number | string; code?: string; objectName?: string; from?: string; to?: string; phone?: string; carNumber?: string; note?: string; smsTemplate?: string };
export type Notice = { notificationId: number | string; title?: string; objectName?: string; notification?: string; created?: string; viewed?: boolean | number | string };
export type Media = { url: string; expires_at?: number };
export type Recording = { from: number; duration: number };
export type API = ReturnType<typeof createAPI>;

export function createAPI(token: string) {
  return async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`);
    return data as T;
  };
}

export function useEndpoint<T>(api: API, path: string, refreshInterval?: number) {
  return useSWR<T, Error>(path, (url: string) => api<T>(url), { refreshInterval, shouldRetryOnError: false });
}

export function localDateTime(at = new Date()) {
  return new Date(at.valueOf() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function download(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}
