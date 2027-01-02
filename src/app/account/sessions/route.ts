import { withAuth } from "@workos-inc/authkit-nextjs";
import { sealData, unsealData } from "iron-session";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readAccountForm } from "../../../lib/account-challenge";
import { sameAccountOrigin } from "../../../lib/account-origin";
import { authConfigured } from "../../../lib/config";
import { accountSessionSchema } from "../../../lib/domain/account-sessions";
import { accountSessionOperation } from "../../../lib/integrations/account-sessions";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie", "Referrer-Policy": "no-referrer" };
const cookieName = "rr-session-verification";
const identifier = z.string().min(1).max(200);
const challengeSchema = z.object({ userId: identifier, sessionId: identifier, target: identifier, challengeId: identifier, requestId: identifier, expiresAt: z.number().int().positive() });
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send"), target: identifier }).strict(),
  z.object({ action: z.literal("confirm"), requestId: identifier, code: z.string().regex(/^\d{6}$/) }).strict(),
  z.object({ action: z.literal("cancel"), requestId: identifier }).strict(),
]);
const sessionData = z.object({ sessions: z.array(accountSessionSchema).max(100) });
const sentData = z.object({ sendVerificationCode: z.discriminatedUnion("__typename", [
  z.object({ __typename: z.literal("VerificationCodeSent"), authenticationChallengeId: identifier, expiresAt: z.iso.datetime({ offset: true }) }),
  z.object({ __typename: z.literal("DailyEmailQuotaExceeded") }),
]) });
const verifiedData = z.object({ verifyCurrentEmail: z.discriminatedUnion("__typename", [
  z.object({ __typename: z.literal("CurrentEmailVerified"), elevatedAccessToken: z.string().min(1).max(16000), expiresAt: z.iso.datetime({ offset: true }) }),
  z.object({ __typename: z.enum(["VerificationCodeExpired", "VerificationCodeIncorrect", "VerificationCodePreviouslyUsed", "VerificationTooManyAttempts"]) }),
]) });

function cookieOptions() {
  return { httpOnly: true, secure: new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!).protocol === "https:", sameSite: "strict" as const, path: "/account/sessions" };
}
function failure(status: number, message = "Your session request could not be confirmed. Reload to check your sessions before trying again.", retryable = false): NextResponse {
  return NextResponse.json({ error: message, retryable }, { status, headers });
}
function clearChallenge(response: NextResponse): NextResponse {
  response.cookies.set(cookieName, "", { ...cookieOptions(), maxAge: 0 });
  return response;
}
async function readChallenge(request: NextRequest): Promise<z.infer<typeof challengeSchema> | null> {
  const value = request.cookies.get(cookieName)?.value;
  if (!value || value.length > 4096) return null;
  try {
    const parsed = challengeSchema.safeParse(await unsealData(value, { password: process.env.WORKOS_COOKIE_PASSWORD!, ttl: 600 }));
    return parsed.success && parsed.data.expiresAt > Date.now() && parsed.data.expiresAt <= Date.now() + 600_000 ? parsed.data : null;
  } catch { return null; }
}
async function checkedSessions(accessToken: string, sessionId: string) {
  const { sessions } = await accountSessionOperation(accessToken, "Sessions", sessionData);
  const current = sessions.filter(session => session.isCurrent);
  const live = (session: z.infer<typeof accountSessionSchema>) => ["active", "Issued"].includes(session.state.tag) && Boolean(session.state.expiresAt && Date.parse(session.state.expiresAt) > Date.now());
  if (new Set(sessions.map(session => session.id)).size !== sessions.length) throw new Error("Invalid sessions");
  if (current.length !== 1 || current[0].id !== sessionId || !live(current[0])) return null;
  return sessions.filter(live);
}
function eligibleTarget(sessions: z.infer<typeof accountSessionSchema>[], target: string, sessionId: string): boolean {
  return target === "others" ? sessions.some(session => session.id !== sessionId) : target !== sessionId && sessions.some(session => session.id === target && !session.isCurrent);
}

export async function GET(): Promise<Response> {
  if (!authConfigured()) return failure(503);
  try {
    const { user, sessionId, accessToken } = await withAuth();
    if (!user || !sessionId) return failure(401);
    if (!accessToken) return failure(403);
    const sessions = await checkedSessions(accessToken, sessionId);
    return sessions ? NextResponse.json({ sessionId, sessions }, { headers }) : failure(401);
  } catch { return failure(503); }
}

export async function POST(request: NextRequest): Promise<Response> {
  if (!authConfigured()) return failure(503);
  if (!sameAccountOrigin(request)) return failure(403);
  try {
    const { user, sessionId, accessToken } = await withAuth();
    if (!user || !sessionId) return failure(401);
    if (!accessToken) return failure(403);
    if (request.headers.get("x-account-session") !== sessionId) return failure(409);
    let input: z.infer<typeof inputSchema>;
    try { input = inputSchema.parse(Object.fromEntries(await readAccountForm(request))); }
    catch { return failure(400); }
    const previous = await readChallenge(request);
    if (input.action !== "send" && (!previous || previous.userId !== user.id || previous.sessionId !== sessionId || previous.requestId !== input.requestId)) return clearChallenge(failure(409));
    if (input.action === "cancel") return clearChallenge(NextResponse.json({ state: "cancelled", sessionId }, { headers }));
    const sessions = await checkedSessions(accessToken, sessionId);
    if (!sessions) return clearChallenge(failure(401));
    const target = input.action === "send" ? input.target : previous!.target;
    if (!eligibleTarget(sessions, target, sessionId)) return clearChallenge(failure(409));

    if (input.action === "send") {
      const { sendVerificationCode: sent } = await accountSessionOperation(accessToken, "SendVerificationCode", sentData);
      if (sent.__typename !== "VerificationCodeSent") return failure(429, "Too many codes requested. Try again later.");
      const expiresAt = Math.min(Date.parse(sent.expiresAt), Date.now() + 600_000);
      if (expiresAt <= Date.now()) return clearChallenge(failure(503));
      const challenge = { userId: user.id, sessionId, target, challengeId: sent.authenticationChallengeId, requestId: crypto.randomUUID(), expiresAt };
      const maxAge = Math.max(1, Math.floor((expiresAt - Date.now()) / 1000));
      const sealed = await sealData(challenge, { password: process.env.WORKOS_COOKIE_PASSWORD!, ttl: maxAge });
      const response = NextResponse.json({ state: "verification", sessionId, requestId: challenge.requestId, expiresAt }, { headers });
      response.cookies.set(cookieName, sealed, { ...cookieOptions(), maxAge });
      return response;
    }

    const { verifyCurrentEmail: verified } = await accountSessionOperation(accessToken, "VerifyCurrentEmail", verifiedData, { authenticationChallengeId: previous!.challengeId, code: input.code });
    if (verified.__typename !== "CurrentEmailVerified") {
      if (verified.__typename === "VerificationCodeIncorrect") return failure(400, "That code is incorrect. Check the email and try again.", true);
      return clearChallenge(failure(400, "This verification code is unavailable or expired. Cancel and request a new code."));
    }
    if (previous!.expiresAt <= Date.now() || Date.parse(verified.expiresAt) <= Date.now()) return clearChallenge(failure(409));
    // Verification is consumed for this exact action. No reusable elevation is sent to the browser.
    if (target === "others") {
      await accountSessionOperation(accessToken, "RevokeAllSessions", z.object({ revokeAllSessions: z.object({ __typename: z.literal("AllSessionsRevoked"), success: z.literal(true) }) }), { currentSessionId: sessionId });
    } else {
      const result = await accountSessionOperation(accessToken, "RevokeSession", z.object({ revokeSession: z.object({ __typename: z.literal("SessionRevoked"), session: z.object({ id: identifier }) }) }), { sessionId: target });
      if (result.revokeSession.session.id !== target) return clearChallenge(failure(503));
    }
    return clearChallenge(NextResponse.json({ state: "complete", sessionId }, { headers }));
  } catch { return clearChallenge(failure(503)); }
}
