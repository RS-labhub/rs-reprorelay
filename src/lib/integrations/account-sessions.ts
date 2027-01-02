import "server-only";
import { z } from "zod";

// Fixed operations from WorkOS Widgets 1.24.1's Client GraphQL contract.
// The application requires fresh email verification before invoking revocation.
const operations = {
  Sessions: "query Sessions { sessions { id isCurrent userAgent lastActivityAt currentLocation { cityName countryISOCode } state { tag expiresAt } } }",
  SendVerificationCode: "mutation SendVerificationCode { sendVerificationCode { __typename ... on VerificationCodeSent { authenticationChallengeId expiresAt } } }",
  VerifyCurrentEmail: "mutation VerifyCurrentEmail($input: VerifyCurrentEmailInput!) { verifyCurrentEmail(input: $input) { __typename ... on CurrentEmailVerified { elevatedAccessToken expiresAt } } }",
  RevokeSession: "mutation RevokeSession($input: RevokeSessionInput!) { revokeSession(input: $input) { __typename ... on SessionRevoked { session { id } } } }",
  RevokeAllSessions: "mutation RevokeAllSessions($input: RevokeAllSessionsInput) { revokeAllSessions(input: $input) { __typename ... on AllSessionsRevoked { success } } }",
} as const;

export async function accountSessionOperation<T>(token: string, operation: keyof typeof operations, schema: z.ZodType<T>, input?: Record<string, string>): Promise<T> {
  const response = await fetch("https://api.workos.com/client/graphql", {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6_000),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "WorkOS-Widgets-Version": "1", "WorkOS-Widgets-Type": "user-sessions" },
    body: JSON.stringify({ operationName: operation, query: operations[operation], variables: input ? { input } : {} }),
  });
  if (!response.ok) throw new Error("Account provider unavailable");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Account provider unavailable");
  const limit = operation === "Sessions" ? 1_048_576 : 32_768;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) throw new Error("Account provider unavailable");
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const envelope = z.object({ data: schema, errors: z.array(z.unknown()).max(0).optional() }).parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  return envelope.data;
}
