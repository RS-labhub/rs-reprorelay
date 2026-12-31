import { withAuth } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";
import { TeamDataProvider } from "@/components/convex-provider";
import { WorkspaceClient } from "@/components/workspace/workspace-client";
import { WorkspaceScreen } from "@/components/workspace/workspace-screen";
import { workerIdSchema } from "@/lib/domain/worker";
import { parseWorkspaceLocation } from "@/lib/domain/workspace-location";

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user, sessionId } = await withAuth();
  if (!user) redirect("/sign-in");
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return <WorkspaceScreen state={{ kind: "error" }} />;
  const query = await searchParams;
  const parsed = workerIdSchema.safeParse(query.workerRequestId);
  const initialWorkerRequestId = query.workerRequestId === undefined ? undefined : parsed.success ? parsed.data : "";
  return <TeamDataProvider initialAuth={{ user, sessionId }}><WorkspaceClient key={initialWorkerRequestId ?? "workspace"} initialWorkerRequestId={initialWorkerRequestId} initialLocation={parseWorkspaceLocation(query)} /></TeamDataProvider>;
}
