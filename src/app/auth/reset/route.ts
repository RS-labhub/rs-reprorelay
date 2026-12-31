import type { NextRequest } from "next/server";
import { authConfigured } from "@/lib/config";
import { accountRedirect, challengeLifetime, setAccountChallenge } from "@/lib/account-challenge";

// WorkOS email links enter here. Exchange only into a private cookie, never a rendered token field.
export async function GET(request: NextRequest): Promise<Response> {
  if (!authConfigured()) return accountRedirect("/sign-in?error=start");
  const configured = new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!);
  const browserHost = request.headers.get("host") ?? request.nextUrl.host;
  if (configured.origin !== `${request.nextUrl.protocol}//${browserHost}`) return accountRedirect(`${configured.origin}/sign-in?error=expired`);
  const tokens = request.nextUrl.searchParams.getAll("token");
  const token = tokens[0];
  if (tokens.length !== 1 || !token || token.length > 2000) return accountRedirect("/sign-in?error=expired");
  return setAccountChallenge(accountRedirect("/sign-in?step=password"), {
    step: "password", mode: "sign-in", joining: false, token, expiresAt: Date.now() + challengeLifetime,
  });
}
