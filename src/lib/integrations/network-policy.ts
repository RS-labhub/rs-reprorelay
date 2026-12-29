import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { publicOrigin } from "../domain/plan";

export async function checkPublicDns(origin: string): Promise<void> {
  const host = new URL(publicOrigin(origin)).hostname;
  const addresses = await lookup(host, { all: true });
  if (!addresses.length || addresses.some(({ address }) => ipaddr.process(address).range() !== "unicast")) {
    throw new Error("Target resolves to a non-public address");
  }
}

export function requestAllowed(url: string, method: string, origin: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === origin && !parsed.username && !parsed.password &&
      ["GET", "HEAD"].includes(method) && ["https:", "http:"].includes(parsed.protocol);
  } catch { return false; }
}
