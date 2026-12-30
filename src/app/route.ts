export function GET() {
  return Response.json({
    product: "R's ReproRelay",
    phase: "foundation",
    message: "The team factory foundation and authenticated team workspace shell are implemented locally. Run and evidence screens remain pending.",
    endpoints: { health: "/api/health", signIn: "/sign-in", callback: "/callback", workspace: "/api/workspace", app: "/app" },
    documentation: "README.md and docs/CONNECTIONS.md",
  });
}
