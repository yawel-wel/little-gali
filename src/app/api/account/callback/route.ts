import { NextRequest, NextResponse } from "next/server";
import { reportError } from "@/lib/report-error";
import {
  getCustomerAccountConfig,
  getCustomerAccountEndpoints,
} from "@/lib/customer-account/config";
import {
  CUSTOMER_AUTH_COOKIE,
  CUSTOMER_AUTH_MAX_AGE_SECONDS,
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_MAX_AGE_SECONDS,
  customerCookieOptions,
  decodeJwtPayload,
  decryptJson,
  encryptJson,
  type CustomerAuthState,
  type CustomerSession,
} from "@/lib/customer-account/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LoginResult = "success" | "cancelled" | "failed";

function redirectBack(
  request: NextRequest,
  returnTo: string,
  result: LoginResult,
): NextResponse {
  const url = new URL(returnTo, request.nextUrl.origin);
  url.searchParams.set("login", result);
  const response = NextResponse.redirect(url);
  response.cookies.set(CUSTOMER_AUTH_COOKIE, "", customerCookieOptions(0));
  return response;
}

/** Shopify sends the customer back here after login. */
export async function GET(request: NextRequest) {
  const config = getCustomerAccountConfig();
  const params = request.nextUrl.searchParams;

  if (!config) {
    return redirectBack(request, "/", "failed");
  }

  const authState = decryptJson<CustomerAuthState>(
    request.cookies.get(CUSTOMER_AUTH_COOKIE)?.value,
    config.sessionSecret,
  );
  const authStateFresh =
    authState &&
    Date.now() / 1000 - authState.createdAt < CUSTOMER_AUTH_MAX_AGE_SECONDS;
  const returnTo = authState?.returnTo ?? "/";

  const oauthError = params.get("error");
  if (oauthError) {
    // access_denied = customer closed or cancelled the Shopify login page.
    if (oauthError !== "access_denied") {
      reportError("Customer login returned an error", oauthError, {
        area: "account",
        description: params.get("error_description") ?? undefined,
      });
    }
    return redirectBack(
      request,
      returnTo,
      oauthError === "access_denied" ? "cancelled" : "failed",
    );
  }

  const code = params.get("code");
  const state = params.get("state");
  if (!authState || !authStateFresh || !code || !state || state !== authState.state) {
    reportError("Customer login callback rejected", "missing or mismatched state", {
      area: "account",
      hasAuthState: Boolean(authState),
      authStateFresh: Boolean(authStateFresh),
      hasCode: Boolean(code),
    });
    return redirectBack(request, returnTo, "failed");
  }

  try {
    const endpoints = await getCustomerAccountEndpoints(config);
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.clientId,
      redirect_uri: `${request.nextUrl.origin}/api/account/callback`,
      code,
      code_verifier: authState.codeVerifier,
    });
    const tokenResponse = await fetch(endpoints.tokenEndpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        // Shopify requires these for public clients (see Customer Account API docs).
        origin: request.nextUrl.origin,
        "user-agent": "little-gali-storefront",
      },
      body,
      cache: "no-store",
    });

    if (!tokenResponse.ok) {
      const text = await tokenResponse.text().catch(() => "");
      reportError("Customer login token exchange failed", text.slice(0, 300), {
        area: "account",
        status: tokenResponse.status,
      });
      return redirectBack(request, returnTo, "failed");
    }

    const tokens = (await tokenResponse.json()) as { id_token?: string };
    const claims = tokens.id_token ? decodeJwtPayload(tokens.id_token) : null;
    if (!tokens.id_token || !claims || typeof claims.sub !== "string") {
      reportError("Customer login token response invalid", "missing id_token or sub", {
        area: "account",
      });
      return redirectBack(request, returnTo, "failed");
    }
    if (claims.nonce !== authState.nonce) {
      reportError("Customer login nonce mismatch", "nonce mismatch", { area: "account" });
      return redirectBack(request, returnTo, "failed");
    }

    const session: CustomerSession = {
      sub: claims.sub,
      email: typeof claims.email === "string" ? claims.email : undefined,
      idToken: tokens.id_token,
      loggedInAt: Math.floor(Date.now() / 1000),
    };

    const response = redirectBack(request, returnTo, "success");
    response.cookies.set(
      CUSTOMER_SESSION_COOKIE,
      encryptJson(session, config.sessionSecret),
      customerCookieOptions(CUSTOMER_SESSION_MAX_AGE_SECONDS),
    );
    return response;
  } catch (error) {
    reportError("Customer login callback failed", error, { area: "account" });
    return redirectBack(request, returnTo, "failed");
  }
}
