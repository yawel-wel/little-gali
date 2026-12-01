import { NextResponse } from "next/server";
import { getCustomerSession } from "@/lib/customer-account/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/account/session → { loggedIn, email? } for the browser. */
export async function GET() {
  const session = await getCustomerSession();
  return NextResponse.json(
    session ? { loggedIn: true, email: session.email ?? null } : { loggedIn: false },
    { headers: { "Cache-Control": "no-store" } },
  );
}
