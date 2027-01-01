export { docManagerPlan as docmanagerPlan } from "./docmanager-readiness-checks";

// Sign-in uses its normal routes, but application and backend writes stay blocked.
export function readinessRequestAllowed(url: string, method: string, appOrigin: string, backendOrigin: string): boolean {
  try {
    const target = new URL(url);
    if (target.username || target.password || !["http:", "https:"].includes(target.protocol)) return false;
    if (target.hostname === "anchorbrowser.io" || target.hostname.endsWith(".anchorbrowser.io")) return false;
    if (["GET", "HEAD"].includes(method)) return true;
    if (target.origin === backendOrigin) return method === "POST" && target.pathname === "/api/query";
    if (target.origin === appOrigin) return method === "POST" && target.pathname === "/auth/start" && target.search === "?mode=sign-in&method=email";
    return false;
  } catch { return false; }
}

type Membership = { team: { _id: string } | null; role: string };
export function independentTeams(firstSubject: string, secondSubject: string, first: Membership[], second: Membership[]): string[] {
  if (!firstSubject || !secondSubject || firstSubject === secondSubject) return [];
  const submit = (role: string) => ["developer", "admin", "owner"].includes(role);
  const approve = (role: string) => ["admin", "owner"].includes(role);
  return [...new Set(first.flatMap(a => {
    const b = second.find(b => a.team && b.team?._id === a.team._id);
    return a.team && b && (submit(a.role) && approve(b.role) || submit(b.role) && approve(a.role)) ? [a.team._id] : [];
  }))];
}
