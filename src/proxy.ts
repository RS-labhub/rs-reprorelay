import { authkitProxy } from "@workos-inc/authkit-nextjs";
import { NextResponse, type NextRequest, type NextFetchEvent } from "next/server";
import { authConfigured } from "./lib/config";

const workosProxy = authkitProxy({ middlewareAuth: { enabled: true, unauthenticatedPaths: ["/", "/sign-in", "/callback", "/join"] } });

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  // Missing credentials never grant access: data lives behind Convex auth/RBAC.
  // This guard only lets the public foundation/status/auth-setup routes boot locally.
  if (!authConfigured()) {
    if (request.nextUrl.pathname.startsWith("/app") || request.nextUrl.pathname.startsWith("/api/workspace")) {
      return NextResponse.json({ error: "Authentication setup required" }, { status: 503 });
    }
    return NextResponse.next();
  }
  return workosProxy(request, event);
}

export const config = { matcher: ["/", "/sign-in", "/sign-out", "/callback", "/join", "/app/:path*", "/api/workspace/:path*"] };
