import { withAuth } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";
import { TeamDataProvider } from "@/components/convex-provider";
import { displayName } from "@/lib/domain/display-name";
import { Settings } from "./settings";

export const metadata = { title: "Account settings | R's ReproRelay" };

export default async function Account({ searchParams }: { searchParams: Promise<{team?: string | string[]}> }) {
  const { user, sessionId } = await withAuth();
  if (!user) redirect("/sign-in");
  const { team } = await searchParams;
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return <main role="alert">Workspace configuration is unavailable.</main>;
  return <TeamDataProvider initialAuth={{ user, sessionId }}>
    <Settings accountName={displayName(user)} team={typeof team === "string" ? team : ""} />
  </TeamDataProvider>;
}
