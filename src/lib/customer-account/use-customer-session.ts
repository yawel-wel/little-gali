"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type CustomerSessionStatus = "loading" | "logged_in" | "logged_out";

/**
 * Whether the customer is logged in with their Shopify account.
 * `enabled = false` skips the request (stays "logged_out").
 */
export function useCustomerSession(enabled: boolean) {
  const [status, setStatus] = useState<CustomerSessionStatus>(
    enabled ? "loading" : "logged_out",
  );
  const inFlight = useRef<Promise<boolean> | null>(null);

  const refresh = useCallback((): Promise<boolean> => {
    if (!enabled) return Promise.resolve(false);
    if (inFlight.current) return inFlight.current;
    const request = fetch("/api/account/session", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { loggedIn: false }))
      .then((data: { loggedIn?: boolean }) => {
        const loggedIn = data.loggedIn === true;
        setStatus(loggedIn ? "logged_in" : "logged_out");
        return loggedIn;
      })
      .catch(() => {
        setStatus("logged_out");
        return false;
      })
      .finally(() => {
        inFlight.current = null;
      });
    inFlight.current = request;
    return request;
  }, [enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Resolves with the current login state, waiting for the first check if needed. */
  const ensureKnown = useCallback(async (): Promise<boolean> => {
    if (status === "logged_in") return true;
    return refresh();
  }, [refresh, status]);

  return { status, refresh, ensureKnown };
}
