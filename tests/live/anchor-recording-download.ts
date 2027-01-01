import { open } from "node:fs/promises";

const apiOrigin = "https://api.anchorbrowser.io";
const maximumBytes = 25 * 1024 * 1024;

/** Operator-only diagnostic download. Recording URLs and credentials never leave this function. */
export async function downloadAnchorRecording(sessionId: string, apiKey: string, path: string, http: typeof fetch = fetch) {
  const endpoint = `${apiOrigin}/v1/sessions/${encodeURIComponent(sessionId)}/recordings/primary/fetch`;
  let target = new URL(endpoint);
  let response: Response | undefined;
  const signal = AbortSignal.timeout(30_000);
  for (let redirects = 0; redirects <= 3; redirects++) {
    const authenticated = target.origin === apiOrigin;
    const storage = target.hostname.endsWith(".amazonaws.com") || target.hostname.endsWith(".r2.cloudflarestorage.com") || target.hostname.endsWith(".anchorbrowser.io");
    if (target.protocol !== "https:" || target.username || target.password || target.port || !authenticated && !storage) throw new Error("UNTRUSTED_RECORDING_DESTINATION");
    response = await http(target.href, { method: "GET", redirect: "manual", signal, headers: authenticated ? { "anchor-api-key": apiKey } : {} });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const next = response.headers.get("location");
      if (!next) throw new Error("MISSING_RECORDING_REDIRECT");
      target = new URL(next, target);
      await response.body?.cancel();
      continue;
    }
    break;
  }
  if (!response?.ok) return { state: "not_ready" as const, status: response?.status ?? 0, bytes: 0 };
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maximumBytes) { await response.body?.cancel(); throw new Error("RECORDING_TOO_LARGE"); }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("RECORDING_BODY_MISSING");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > maximumBytes) throw new Error("RECORDING_TOO_LARGE");
      chunks.push(part.value);
    }
  } catch { await reader.cancel().catch(() => {}); throw new Error("RECORDING_READ_FAILED"); }
  const buffer = Buffer.concat(chunks);
  if (bytes < 16 || buffer.toString("ascii", 4, 8) !== "ftyp") throw new Error("RECORDING_NOT_MP4");
  const file = await open(path, "wx", 0o600);
  try { await file.writeFile(buffer); await file.sync(); }
  finally { await file.close(); }
  return { state: "saved" as const, status: response.status, bytes };
}
