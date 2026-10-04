import { storage } from "@/src/utils/storage";

// BizKhata backend hosted on Render
const BASE = "https://bizkhata.onrender.com/api";

export const TOKEN_KEY = "bizkhata_session_token";

// In-memory copy of the token so requests don't await storage every time.
let memToken: string | null = null;

export function setToken(token: string | null) {
  memToken = token;
}

export async function loadToken(): Promise<string | null> {
  if (memToken) return memToken;
  const stored = await storage.secureGet<string>(TOKEN_KEY, "");
  memToken = stored && stored.length > 0 ? stored : null;
  return memToken;
}

export async function saveToken(token: string) {
  memToken = token;
  await storage.secureSet(TOKEN_KEY, token);
}

export async function clearToken() {
  memToken = null;
  await storage.secureRemove(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

type Options = {
  method?: string;
  body?: any;
  raw?: boolean; // return text instead of json
};

export async function api<T = any>(
  path: string,
  opts: Options = {}
): Promise<T> {
  const token = await loadToken();

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body != null ? JSON.stringify(opts.body) : undefined,
  });

  if (res.status === 401) {
    memToken = null;
    throw new ApiError(401, "unauthorized");
  }

  if (opts.raw) {
    const text = await res.text();

    if (!res.ok) {
      throw new ApiError(res.status, text);
    }

    return text as unknown as T;
  }

  let data: any = null;

  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const detail =
      (data && (data.detail || data.message)) || "error";

    throw new ApiError(
      res.status,
      typeof detail === "string"
        ? detail
        : JSON.stringify(detail)
    );
  }

  return data as T;
}
