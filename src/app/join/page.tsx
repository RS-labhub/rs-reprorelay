import { withAuth } from "@workos-inc/authkit-nextjs";
import { TeamDataProvider } from "@/components/convex-provider";
import { ConnectedJoin } from "@/components/workspace/connected-join";
import { JoinInvitation } from "@/components/workspace/join-invitation";
import { authConfigured } from "@/lib/config";

export default async function JoinPage() {
  if (!authConfigured() || !process.env.NEXT_PUBLIC_CONVEX_URL) return <JoinInvitation session="unavailable" />;
  const { user, sessionId } = await withAuth();
  if (!user) return <JoinInvitation session="signed_out" />;
  return <TeamDataProvider initialAuth={{ user, sessionId }}><ConnectedJoin /></TeamDataProvider>;
}
