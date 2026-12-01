import { createHash, randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isLoginForPreviewEnabled } from "@/lib/feature-flags";
import { reportError } from "@/lib/report-error";
import {
  CUSTOMER_ACCOUNT_SCOPE,
  getCustomerAccountConfig,
  getCustomerAccountEndpoints,
} from "@/lib/customer-account/config";
import {
  CUSTOMER_AUTH_COOKIE,
  CUSTOMER_AUTH_MAX_AGE_SECONDS,
  customerCookieOptions,
  encryptJson,
  sanitizeReturnTo,
  type CustomerAuthState,
} from "@/lib/customer-account/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function withLoginResult(returnTo: string, result: string): string {
  const url = new URL(returnTo, "http://placeholder");
  url.searchParams.set("login", result);
  return `${url.pathname}${url.search}`;
}

/** GET /api/account/login?returnTo=/upload?mode=classic&locale=he → Shopify login page. */
export async function GET(request: NextRequest) {
  const returnTo = sanitizeReturnTo(request.nextUrl.searchParams.get("returnTo"));
  const config = getCustomerAccountConfig();

  if (!isLoginForPreviewEnabled() || !config) {
    if (isLoginForPreviewEnabled()) {
      reportError("Customer login is not configured", "missing env vars", {
        area: "account",
      });
    }
    return NextResponse.redirect(
      new URL(withLoginResult(returnTo, "unavailable"), request.nextUrl.origin),
    );
  }

  try {
    const endpoints = await getCustomerAccountEndpoints(config);
    const state = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    const codeVerifier = randomBytes(48).toString("base64url");
    const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
    const locale = request.nextUrl.searchParams.get("locale") === "en" ? "en" : "he";

    const authorizeUrl = new URL(endpoints.authorizationEndpoint);
    authorizeUrl.searchParams.set("scope", CUSTOMER_ACCOUNT_SCOPE);
    authorizeUrl.searchParams.set("client_id", config.clientId);
    authorizeUrl.searchParams.set("response_type", "code");
    authorizeUrl.searchParams.set(
      "redirect_uri",
      `${request.nextUrl.origin}/api/account/callback`,
    );
    authorizeUrl.searchParams.set("state", state);
    authorizeUrl.searchParams.set("nonce", nonce);
    authorizeUrl.searchParams.set("code_challenge", codeChallenge);
    authorizeUrl.searchParams.set("code_challenge_method", "S256");
    authorizeUrl.searchParams.set("locale", locale);

    const authState: CustomerAuthState = {
      state,
      nonce,
      codeVerifier,
      returnTo,
      createdAt: Math.floor(Date.now() / 1000),
    };

    const response = NextResponse.redirect(authorizeUrl.toString());
    response.cookies.set(
      CUSTOMER_AUTH_COOKIE,
      encryptJson(authState, config.sessionSecret),
      customerCookieOptions(CUSTOMER_AUTH_MAX_AGE_SECONDS),
    );
    return response;
  } catch (error) {
    reportError("Customer login start failed", error, { area: "account" });
    return NextResponse.redirect(
      new URL(withLoginResult(returnTo, "failed"), request.nextUrl.origin),
    );
  }
}
