import { NextRequest, NextResponse } from "next/server";
import { reportError } from "@/lib/report-error";
import {
  getCustomerAccountConfig,
  getCustomerAccountEndpoints,
} from "@/lib/customer-account/config";
import {
  CUSTOMER_SESSION_COOKIE,
  customerCookieOptions,
  getCustomerSession,
} from "@/lib/customer-account/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/account/logout → clears our cookie and logs out of Shopify too. */
export async function GET(request: NextRequest) {
  const home = new URL("/", request.nextUrl.origin);
  const config = getCustomerAccountConfig();
  const session = await getCustomerSession();

  let target = home.toString();
  if (config && session) {
    try {
      const endpoints = await getCustomerAccountEndpoints(config);
      const logoutUrl = new URL(endpoints.endSessionEndpoint);
      logoutUrl.searchParams.set("id_token_hint", session.idToken);
      logoutUrl.searchParams.set("post_logout_redirect_uri", home.toString());
      target = logoutUrl.toString();
    } catch (error) {
      reportError("Customer logout failed", error, { area: "account" });
    }
  }

  const response = NextResponse.redirect(target);
  response.cookies.set(CUSTOMER_SESSION_COOKIE, "", customerCookieOptions(0));
  return response;
}
