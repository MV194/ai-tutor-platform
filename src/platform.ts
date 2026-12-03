import { createClient } from "@supabase/supabase-js";
import { authLinkError } from "./auth";
const env = (import.meta as unknown as { env: Record<string, string> }).env;
// Capture link errors before SDK initialization consumes the URL fragment.
export const authCallbackError =
  typeof window === "undefined" ? null : authLinkError(window.location.href);
export const supabase =
  env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
    ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
    : null;
export async function request(path: string, method = "GET", body?: unknown) {
  const session = await supabase?.auth.getSession();
  const response = await fetch(`/api${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${session?.data.session?.access_token || ""}`,
      ...(body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
    },
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}
export async function uploadDocument(
  path: string,
  data: FormData,
  progress: (percent: number) => void,
) {
  const file = data.get("file");
  if (!(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024)
    throw new Error("Choose a file between 1 byte and 10 MB.");
  const metadata = {
    name: file.name,
    mime: file.type,
    size: file.size,
    document_type: data.get("document_type"),
  };
  const signed = await request(`${path}/sign`, "POST", metadata);
  // Bytes go straight to private storage, avoiding Vercel's function payload limit.
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signed.signedUrl);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", "max-age=0");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        progress(Math.min(95, Math.round((e.loaded / e.total) * 95)));
    };
    xhr.onerror = () =>
      reject(new Error("Upload interrupted. Retry this file."));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        let message = "Upload failed; retry this file.";
        try {
          message = JSON.parse(xhr.responseText).error || message;
        } catch {}
        reject(new Error(message));
      }
    };
    xhr.send(file);
  });
  await request(`${path}/finalize`, "POST", { ...metadata, path: signed.path });
  progress(100);
}
