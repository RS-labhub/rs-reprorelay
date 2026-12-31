import { sealData, unsealData } from "iron-session";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

export const accountEmail = z.string().trim().max(254).email();
export const challengeLifetime = 600_000;
const cookieName = "rr-email-challenge";
const opaque = z.string().min(1).max(2000);
const context = z.object({
  mode: z.enum(["sign-in", "sign-up"]), joining: z.boolean(), email: accountEmail,
  expiresAt: z.number().int().positive(), resendAfter: z.number().int().nonnegative(),
});
const challengeSchema = z.discriminatedUnion("step", [
  context.extend({ step: z.literal("verify"), pending: opaque, userId: z.string().min(1).max(200).optional() }),
  context.extend({ step: z.literal("totp"), pending: opaque, challengeId: z.string().min(1).max(200) }),
  context.extend({ step: z.literal("magic") }),
  z.object({ step: z.literal("password"), mode: z.literal("sign-in"), joining: z.literal(false), token: opaque, expiresAt: z.number().int().positive() }),
]);
export type AccountChallenge = z.infer<typeof challengeSchema>;

function cookieOptions() {
  return { httpOnly: true, secure: new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!).protocol === "https:", sameSite: "lax" as const, path: "/auth/start" };
}
export function accountRedirect(location: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
export async function readAccountChallenge(request: NextRequest): Promise<AccountChallenge | null> {
  try {
    const sealed = request.cookies.get(cookieName)?.value;
    if (!sealed || sealed.length > 4096) return null;
    const data = challengeSchema.safeParse(await unsealData(sealed, { password: process.env.WORKOS_COOKIE_PASSWORD!, ttl: 600 }));
    if (!data.success || data.data.expiresAt <= Date.now() || data.data.expiresAt > Date.now() + challengeLifetime) return null;
    return data.data;
  } catch {
    return null;
  }
}
export async function setAccountChallenge(response: NextResponse, challenge: AccountChallenge): Promise<NextResponse> {
  const maxAge = Math.max(1, Math.ceil((challenge.expiresAt - Date.now()) / 1000));
  const sealed = await sealData(challenge, { password: process.env.WORKOS_COOKIE_PASSWORD!, ttl: maxAge });
  response.cookies.set(cookieName, sealed, { ...cookieOptions(), maxAge });
  return response;
}
export function clearAccountChallenge(response: NextResponse): NextResponse {
  response.cookies.set(cookieName, "", { ...cookieOptions(), maxAge: 0 });
  return response;
}

export async function readAccountForm(request: NextRequest): Promise<URLSearchParams> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded" || Number(request.headers.get("content-length")) > 8192) throw new Error("Invalid account form");
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    if (reader) while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8192) { void reader.cancel().catch(() => undefined); throw new Error("Account form too large"); }
      chunks.push(value);
    }
  } finally {
    reader?.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const fields = new URLSearchParams(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  for (const key of fields.keys()) if (fields.getAll(key).length !== 1) throw new Error("Duplicate account field");
  return fields;
}
