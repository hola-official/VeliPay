// TESTNET ONLY: hands out the demo auditor view key for the 1-click auditor demo.
export const dynamic = "force-dynamic";
export function GET() {
  const viewKey = process.env.AUDITOR_VIEW_KEY;
  if (!viewKey) return Response.json({ error: "DemoDisabled" }, { status: 503 });
  return Response.json({ viewKey });
}
