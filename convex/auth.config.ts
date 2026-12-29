import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

// Set in the Convex deployment, not only Next.js's .env.local.
const clientId = env.WORKOS_CLIENT_ID;
if (!clientId) throw new Error("Set WORKOS_CLIENT_ID in your Convex deployment before starting it");

export default {
  providers: [
    { type: "customJwt", issuer: "https://api.workos.com/", algorithm: "RS256", jwks: `https://api.workos.com/sso/jwks/${clientId}`, applicationID: clientId },
    { type: "customJwt", issuer: `https://api.workos.com/user_management/${clientId}`, algorithm: "RS256", jwks: `https://api.workos.com/sso/jwks/${clientId}` },
  ],
} satisfies AuthConfig;
