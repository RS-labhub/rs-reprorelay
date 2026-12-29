export function GET() {
  return Response.json({
    product: "R's ReproRelay",
    phase: "foundation",
    message: "The team factory backend is initialized. The designed dashboard is the next slice.",
    endpoints: { health: "/api/health", signIn: "/sign-in", callback: "/callback", workspace: "/api/workspace" },
    documentation: "README.md and docs/CONNECTIONS.md",
  });
}
