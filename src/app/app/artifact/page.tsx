import { withAuth } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";
import { TeamDataProvider } from "@/components/convex-provider";
import { ArtifactApprovalUnavailable, ConnectedArtifactApproval } from "@/components/workspace/artifact-approval";
import { decodeArtifactRequest } from "@/lib/domain/artifact-delivery";

export default async function ArtifactApprovalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user, sessionId } = await withAuth();
  if (!user) redirect("/sign-in");
  const query = await searchParams;
  let request;
  try { request = decodeArtifactRequest(typeof query.request === "string" ? query.request : ""); }
  catch { return <ArtifactApprovalUnavailable />; }
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return <ArtifactApprovalUnavailable />;
  return <TeamDataProvider initialAuth={{ user, sessionId }}><ConnectedArtifactApproval request={request} /></TeamDataProvider>;
}
