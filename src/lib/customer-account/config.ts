/**
 * Shopify Customer Account API (customer login for the headless store).
 *
 * Env vars (server only):
 * - SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID: Shopify admin → Sales channels → Headless
 *   → your storefront → Customer Account API → Credentials (public client).
 * - CUSTOMER_SESSION_SECRET: random string, 32+ characters. Encrypts the login cookie.
 * - SHOPIFY_STORE_DOMAIN (already set for the Storefront API): used to discover the
 *   login endpoints at https://<domain>/.well-known/openid-configuration.
 * - SHOPIFY_SHOP_ID (optional): numeric shop ID. Fallback when discovery fails.
 *
 * Turn the feature on with NEXT_PUBLIC_LOGIN_FOR_PREVIEW=true (feature-flags.ts).
 */

export type CustomerAccountConfig = {
  clientId: string;
  sessionSecret: string;
  storeDomain: string | undefined;
  shopId: string | undefined;
};

export type CustomerAccountEndpoints = {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  endSessionEndpoint: string;
};

export const CUSTOMER_ACCOUNT_SCOPE = "openid email customer-account-api:full";

export function getCustomerAccountConfig(): CustomerAccountConfig | null {
  const clientId = process.env.SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID?.trim();
  const sessionSecret = process.env.CUSTOMER_SESSION_SECRET?.trim();
  const storeDomain = process.env.SHOPIFY_STORE_DOMAIN?.trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  const shopId = process.env.SHOPIFY_SHOP_ID?.trim();

  if (!clientId || !sessionSecret || sessionSecret.length < 32) {
    return null;
  }
  if (!storeDomain && !shopId) {
    return null;
  }
  return { clientId, sessionSecret, storeDomain, shopId };
}

let cachedEndpoints: { value: CustomerAccountEndpoints; at: number } | null = null;
const ENDPOINTS_CACHE_MS = 6 * 60 * 60 * 1000;

function endpointsFromShopId(shopId: string): CustomerAccountEndpoints {
  const base = `https://shopify.com/authentication/${shopId}`;
  return {
    authorizationEndpoint: `${base}/oauth/authorize`,
    tokenEndpoint: `${base}/oauth/token`,
    endSessionEndpoint: `${base}/logout`,
  };
}

/** Login endpoints, from Shopify's OpenID discovery document (cached). */
export async function getCustomerAccountEndpoints(
  config: CustomerAccountConfig,
): Promise<CustomerAccountEndpoints> {
  if (cachedEndpoints && Date.now() - cachedEndpoints.at < ENDPOINTS_CACHE_MS) {
    return cachedEndpoints.value;
  }

  if (config.storeDomain) {
    try {
      const response = await fetch(
        `https://${config.storeDomain}/.well-known/openid-configuration`,
        { cache: "no-store" },
      );
      if (response.ok) {
        const data = (await response.json()) as {
          authorization_endpoint?: string;
          token_endpoint?: string;
          end_session_endpoint?: string;
        };
        if (
          data.authorization_endpoint &&
          data.token_endpoint &&
          data.end_session_endpoint
        ) {
          const value = {
            authorizationEndpoint: data.authorization_endpoint,
            tokenEndpoint: data.token_endpoint,
            endSessionEndpoint: data.end_session_endpoint,
          };
          cachedEndpoints = { value, at: Date.now() };
          return value;
        }
      }
      if (!config.shopId) {
        throw new Error(
          `OpenID discovery failed for ${config.storeDomain} (HTTP ${response.status})`,
        );
      }
    } catch (error) {
      if (!config.shopId) {
        throw error;
      }
    }
  }

  // shopId is set here (config requires storeDomain or shopId).
  const value = endpointsFromShopId(config.shopId as string);
  cachedEndpoints = { value, at: Date.now() };
  return value;
}
