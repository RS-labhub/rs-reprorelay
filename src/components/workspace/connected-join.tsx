"use client";

import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { useConvexAuth, useConvexConnectionState, useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { displayName } from "@/lib/domain/display-name";
import { JoinInvitation } from "./join-invitation";

export function ConnectedJoin() {
  const { user, loading } = useAuth();
  const auth = useConvexAuth();
  const connection = useConvexConnectionState();
  const inspect = useMutation(api.invitations.inspect);
  const accept = useMutation(api.invitations.accept);
  const session = !loading && !user ? "signed_out" : !connection.isWebSocketConnected && connection.hasEverConnected ? "unavailable" : loading || auth.isLoading ? "loading" : !auth.isAuthenticated ? "signed_out" : "ready";
  return <JoinInvitation key={user?.id || "anonymous"} session={session} accountName={displayName(user)} actions={{ inspect: token => inspect({ token }), accept: input => accept(input) }} />;
}
