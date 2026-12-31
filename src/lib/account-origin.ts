import type { NextRequest } from "next/server";

export function sameAccountOrigin(request: NextRequest): boolean {
  // NextURL normalizes loopback IPs to localhost. Compare the original browser host including its port.
  const host = request.headers.get("host") ?? request.nextUrl.host;
  return request.headers.get("origin") === `${request.nextUrl.protocol}//${host}`;
}
