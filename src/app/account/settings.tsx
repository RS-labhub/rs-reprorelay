"use client";

import { useCallback, useSyncExternalStore } from "react";
import { AccountShell } from "./shell";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useAccessToken, useAuth } from "@workos-inc/authkit-nextjs/components";
import { AccountWidget } from "./widgets";
import { readTheme, subscribeTheme } from "@/lib/ui/theme";

export function Settings({ accountName, team }: { accountName: string; team: string }) {
  const { user, loading } = useAuth();
  const { isAuthenticated } = useConvexAuth();
  const memberships = useQuery(api.teams.mine, user && isAuthenticated ? {} : "skip");
  const { getAccessToken } = useAccessToken();
  const appearance = useSyncExternalStore(subscribeTheme, readTheme, () => "light" as const);
  const authorize = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) throw new Error("Sign in again to manage your account.");
    return token;
  }, [getAccessToken]);
  if (loading) return <p role="status">Checking your session…</p>;
  if (!user) return <p role="alert">Your session ended. <a href="/sign-in">Sign in again</a></p>;
  return <AccountShell accountName={accountName} team={team} memberships={isAuthenticated ? memberships : undefined}>{section =>
    <AccountWidget key={user.id} section={section} appearance={appearance} authorize={authorize} />
  }</AccountShell>;
}
