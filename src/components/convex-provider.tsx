"use client";

import { useCallback, useState, type ReactNode } from "react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { AuthKitProvider, useAccessToken, useAuth } from "@workos-inc/authkit-nextjs/components";

// Ready for the authenticated dashboard slice; deliberately not mounted on JSON status routes.
export function TeamDataProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) throw new Error("Configure NEXT_PUBLIC_CONVEX_URL before opening the team application");
    return new ConvexReactClient(url);
  });
  return <AuthKitProvider><ConvexProviderWithAuth client={client} useAuth={useWorkOSAuth}>{children}</ConvexProviderWithAuth></AuthKitProvider>;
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
