export function GET() {
  return Response.json({ product: "R's ReproRelay", status: "ok", phase: "foundation" }, {
    headers: { "Cache-Control": "no-store" },
  });
}
