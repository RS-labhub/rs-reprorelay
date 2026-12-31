import { handleAuth } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";
import { authConfigured } from "@/lib/config";

export async function GET(request: NextRequest) {
  if (!authConfigured()) return Response.json({ error: "WorkOS setup required." }, { status: 503 });
  return handleAuth({
    baseURL: new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!).origin,
    returnPathname: "/app",
    onError: () => new Response(null, { status: 303, headers: { Location: "/sign-in?error=callback", "Cache-Control": "no-store" } }),
  })(request);
}
