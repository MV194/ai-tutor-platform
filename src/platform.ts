import { createClient } from "@supabase/supabase-js";
const env = (import.meta as unknown as { env: Record<string, string> }).env;
export const supabase =
  env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
    ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
    : null;
export async function request(path: string, method = "GET", body?: unknown) {
  const auth = supabase?.auth;
  if (!auth) throw new Error("Supabase is not configured.");
  const { data: { session } } = await auth.getSession();
  const sessionError = "Your session ended. Sign in again and reopen this assessment.";
  if (!session) throw new Error(sessionError);

  const freshToken = async () => {
    const { data, error } = await auth.refreshSession();
    if (error || !data.session || data.session.user.id !== session.user.id)
      throw new Error(sessionError);
    return data.session.access_token;
  };

  const send = (token: string) => fetch("/api" + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });

  // The server uses the same token for persistence after the Gemini call.
  const longRequest = method === "POST" && /\/(analyze|extract|chat)$/.test(path);
  const refreshFirst = longRequest && (session.expires_at ?? 0) * 1000 - Date.now() < 5 * 60_000;
  let response = await send(refreshFirst ? await freshToken() : session.access_token);
  let data = await response.json();
  // This code is returned by auth middleware before any route performs a write.
  if (response.status === 401 && data.code === "AUTH_REQUIRED" && !refreshFirst) {
    response = await send(await freshToken());
    data = await response.json();
  }
  if (response.status === 401 && data.code === "AUTH_REQUIRED") throw new Error(sessionError);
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
