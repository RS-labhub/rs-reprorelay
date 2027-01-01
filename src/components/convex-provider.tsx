"use client";

import { useCallback, useState, type ComponentProps, type ReactNode } from "react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { AuthKitProvider, useAccessToken, useAuth } from "@workos-inc/authkit-nextjs/components";
import { SessionBoundary } from "./session-boundary";
import { AccountSessionGuard } from "./account-session-guard";
import { AccountAvatarProvider } from "./account-avatar";
import { storedAvatar } from "@/lib/domain/avatar";
import { createTeamLogger } from "@/lib/ui/convex-logger";

// Mounted only on authenticated application pages, never on JSON status routes.
export function TeamDataProvider({ children, initialAuth }: { children: ReactNode; initialAuth?: ComponentProps<typeof AuthKitProvider>["initialAuth"] }) {
  const [client] = useState(() => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) throw new Error("Configure NEXT_PUBLIC_CONVEX_URL before opening the team application");
    return new ConvexReactClient(url, { logger: createTeamLogger() });
  });
  return <AuthKitProvider initialAuth={initialAuth}><SessionBoundary /><AuthenticatedContent><ConvexProviderWithAuth client={client} useAuth={useWorkOSAuth}>{children}</ConvexProviderWithAuth></AuthenticatedContent></AuthKitProvider>;
}

function AuthenticatedContent({ children }: { children: ReactNode }) {
  const { user, sessionId, loading } = useAuth();
  if (loading) return <main role="status">Checking your session…</main>;
  if (!user || !sessionId) return <main role="alert">Your session ended. <a href="/sign-in?error=expired">Sign in again</a></main>;
  return <AccountSessionGuard key={`${user.id}:${sessionId}`} sessionId={sessionId}><AccountAvatarProvider names={user} initialChoice={storedAvatar(user.metadata, user)} sessionId={sessionId}>{children}</AccountAvatarProvider></AccountSessionGuard>;
}

function useWorkOSAuth() {
  const { user, loading } = useAuth();
  const { getAccessToken, refresh } = useAccessToken();
  const fetchAccessToken = useCallback(async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
    if (!user) return null;
    try { return (forceRefreshToken ? await refresh() : await getAccessToken()) ?? null; }
    catch { return null; }
  }, [user, refresh, getAccessToken]);
  return { isLoading: loading, isAuthenticated: Boolean(user), fetchAccessToken };
}
