import { signOut } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";
import { authConfigured } from "@/lib/config";

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) return Response.json({ error: "Invalid origin" }, { status: 403 });
  if (!authConfigured()) return Response.json({ error: "WorkOS setup required." }, { status: 503 });
  await signOut();
}
