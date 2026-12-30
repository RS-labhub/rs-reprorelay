import { handleAuth } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";
import { authConfigured } from "@/lib/config";

export async function GET(request: NextRequest) {
  if (!authConfigured()) return Response.json({ error: "WorkOS setup required." }, { status: 503 });
  return handleAuth({ returnPathname: "/app" })(request);
}
