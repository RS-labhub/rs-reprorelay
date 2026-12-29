import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";
import { authConfigured } from "@/lib/config";

export async function GET() {
  if (!authConfigured()) return Response.json({ error: "WorkOS setup required. Follow docs/CONNECTIONS.md." }, { status: 503 });
  redirect(await getSignInUrl());
}
