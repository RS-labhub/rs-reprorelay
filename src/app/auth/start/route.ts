import { getSignInUrl, getSignUpUrl, getWorkOS, saveSession, withAuth } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { authConfigured } from "@/lib/config";
import { sameAccountOrigin } from "@/lib/account-origin";
import { accountEmail, accountRedirect as seeOther, challengeLifetime, clearAccountChallenge, readAccountChallenge, readAccountForm, setAccountChallenge, type AccountChallenge } from "@/lib/account-challenge";

const pendingSchema = z.object({
  code: z.enum(["email_verification_required", "mfa_challenge"]),
  pending_authentication_token: z.string().min(1).max(2000),
  user_id: z.string().min(1).max(200).optional(),
  authentication_factors: z.array(z.object({ id: z.string(), type: z.string() })).optional(),
});
const methods = new Set(["google", "github", "email", "verify", "totp", "magic", "send-code", "reset", "resend", "password"]);

export async function POST(request: NextRequest): Promise<Response> {
  if (!sameAccountOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const query = request.nextUrl.searchParams;
  const mode = query.get("mode");
  const method = query.get("method");
  if ((mode !== "sign-in" && mode !== "sign-up") || !method || !methods.has(method) || (mode === "sign-up" && (method === "reset" || method === "password"))) return new Response("Unknown account action", { status: 400 });
  const joining = query.get("from") === "join";
  const destination = joining ? "/join" : "/app";
  const page = (params: string) => `/${mode}?${params}${joining ? "&from=join" : ""}`;
  const retry = () => seeOther(page("error=start"));
  if (!authConfigured()) return retry();
  try {
    const redirectUri = process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!;
    const { origin } = new URL(redirectUri);
    if (origin !== request.headers.get("origin")) return seeOther(origin + page("host=changed"));
    if ((await withAuth()).user) return seeOther(destination);
    const workos = getWorkOS();
    const users = workos.userManagement;
    if (method === "google" || method === "github") {
      // AuthKit owns the sealed state and verifier cookie. Keep both when selecting the OAuth provider.
      const start = mode === "sign-up" ? getSignUpUrl : getSignInUrl;
      const params = new URL(await start({ redirectUri, returnTo: destination })).searchParams;
      const state = params.get("state");
      const codeChallenge = params.get("code_challenge");
      if (!state || !codeChallenge || params.get("code_challenge_method") !== "S256") return retry();
      return seeOther(users.getAuthorizationUrl({ provider: method === "google" ? "GoogleOAuth" : "GitHubOAuth", redirectUri, state, codeChallenge, codeChallengeMethod: "S256" }));
    }
    const fields = await readAccountForm(request);
    const challenge = (value: AccountChallenge) => setAccountChallenge(seeOther(page(`step=${value.step}`)), value);
    let email = "";
    try {
      let result;
      if (method === "verify" || method === "totp" || method === "magic" || method === "resend" || method === "password") {
        const saved = await readAccountChallenge(request);
        if (!saved || saved.mode !== mode || saved.joining !== joining || (method !== "resend" && saved.step !== method)) return clearAccountChallenge(seeOther(page("error=expired")));
        if (method === "password" && saved.step === "password") {
          const newPassword = fields.get("password");
          if (!newPassword || newPassword.length < 8 || newPassword.length > 256) return seeOther(page("step=password&error=password"));
          if (fields.get("confirmPassword") !== newPassword) return seeOther(page("step=password&error=confirmation"));
          await users.resetPassword({ token: saved.token, newPassword });
          return clearAccountChallenge(seeOther("/sign-in?reset=complete"));
        }
        if (saved.step === "password") return seeOther(page("error=expired"));
        email = saved.email;
        if (method === "resend") {
          if (saved.step === "totp") return seeOther(page("error=expired"));
          if (Date.now() < saved.resendAfter) return seeOther(page(`step=${saved.step}&error=wait`));
          if (saved.step === "magic") await users.createMagicAuth({ email });
          else if (saved.userId) await users.sendVerificationEmail({ userId: saved.userId });
          else return seeOther(page("error=expired"));
          return setAccountChallenge(seeOther(page(`step=${saved.step}&resent=1`)), { ...saved, resendAfter: Date.now() + 60_000 });
        }
        const code = fields.get("code")?.trim();
        if (!code || !/^\d{6}$/.test(code)) return seeOther(page(`step=${method}&error=code`));
        if (method === "magic") result = await users.authenticateWithMagicAuth({ email, code });
        else if (method === "verify" && saved.step === "verify") result = await users.authenticateWithEmailVerification({ pendingAuthenticationToken: saved.pending, code });
        else if (method === "totp" && saved.step === "totp") result = await users.authenticateWithTotp({ pendingAuthenticationToken: saved.pending, authenticationChallengeId: saved.challengeId, code });
        else return retry();
      } else {
        const address = accountEmail.safeParse(fields.get("email"));
        if (!address.success) return seeOther(page("error=email"));
        email = address.data;
        if (method === "reset" && mode === "sign-in") {
          await users.createPasswordReset({ email }).catch(() => undefined);
          return seeOther(page("reset=sent"));
        }
        if (method === "send-code") {
          await users.createMagicAuth({ email });
          return await challenge({ mode, joining, email, step: "magic", expiresAt: Date.now() + challengeLifetime, resendAfter: Date.now() + 60_000 });
        }
        if (method !== "email") return retry();
        const password = fields.get("password");
        if (!password || password.length > 256 || (mode === "sign-up" && password.length < 8)) return seeOther(page("error=password"));
        if (mode === "sign-up") {
          const name = fields.get("name")?.trim();
          if (!name || name.length > 120) return seeOther(page("error=name"));
          const [firstName, ...rest] = name.split(/\s+/);
          await users.createUser({ email, password, firstName, lastName: rest.join(" ") || undefined });
        }
        result = await users.authenticateWithPassword({ email, password });
      }
      await saveSession(result, request);
      return clearAccountChallenge(seeOther(destination));
    } catch (error) {
      const parsed = pendingSchema.safeParse((error as { rawData?: unknown })?.rawData);
      if (parsed.success && email) {
        const data = parsed.data;
        const common = { mode, joining, email, pending: data.pending_authentication_token, expiresAt: Date.now() + challengeLifetime, resendAfter: Date.now() + 60_000 } as const;
        if (data.code === "email_verification_required") return await challenge({ ...common, step: "verify", userId: data.user_id });
        const factor = data.authentication_factors?.find(item => item.type === "totp");
        if (factor) {
          const { id } = await workos.multiFactorAuth.challengeFactor({ authenticationFactorId: factor.id });
          return await challenge({ ...common, step: "totp", challengeId: id });
        }
      }
      if (method === "verify" || method === "totp" || method === "magic") return seeOther(page(`step=${method}&error=code`));
      if (method === "password") return seeOther(page("step=password&error=reset"));
      if (method === "resend") return seeOther(page("error=start"));
      return seeOther(page(method === "email" ? "error=credentials" : "error=start"));
    }
  } catch {
    return retry();
  }
}
