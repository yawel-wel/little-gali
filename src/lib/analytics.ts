import mixpanel from "mixpanel-browser";
import type { BookColor } from "@/lib/book-color";

// ─── Event names ─────────────────────────────────────────────────────────────

export const ANALYTICS_EVENTS = {
  // Booklet flow
  BOOKLET_FLOW_STARTED: "booklet_flow_started",
  BOOKLET_UPLOAD_STARTED: "booklet_upload_started",
  BOOKLET_UPLOAD_COMPLETED: "booklet_upload_completed",
  BOOKLET_BW_PREVIEW_VIEWED: "booklet_bw_preview_viewed",
  BOOKLET_COLOR_PREVIEW_VIEWED: "booklet_color_preview_viewed",
  BOOKLET_STYLE_SELECTED: "booklet_style_selected",
  BOOKLET_IMAGE_REPLACED: "booklet_image_replaced",
  BOOKLET_REGENERATED: "booklet_regenerated",
  BOOKLET_ORIGINAL_COMPARED: "booklet_original_compared",
  BOOKLET_IMAGE_ENLARGED: "booklet_image_enlarged",
  BOOKLET_LIMIT_REACHED: "booklet_limit_reached",
  BOOKLET_CHANGES_EXHAUSTED: "booklet_changes_exhausted",
  BOOKLET_ADDED_TO_CART: "booklet_added_to_cart",
  // Framed photo flow
  FRAME_FLOW_STARTED: "frame_flow_started",
  FRAME_UPLOAD_STARTED: "frame_upload_started",
  FRAME_UPLOAD_COMPLETED: "frame_upload_completed",
  FRAME_PREVIEW_VIEWED: "frame_preview_viewed",
  FRAME_STYLE_SELECTED: "frame_style_selected",
  FRAME_REGENERATED: "frame_regenerated",
  FRAME_ADDED_TO_CART: "frame_added_to_cart",
  // Cart upsells for a book in the cart (matching blanket, framed page)
  BOOK_UPSELL_SHOWN: "book_upsell_shown",
  BOOK_UPSELL_ADDED: "book_upsell_added",
  BOOK_UPSELL_REMOVED: "book_upsell_removed",
  // Crop editor (tracks whether the suggest-crop feature is worth keeping)
  CROP_SUGGESTION_RESULT: "crop_suggestion_result",
  CROP_FACE_WARNING_SHOWN: "crop_face_warning_shown",
  CROP_SAVED: "crop_saved",
  // Home page
  HOME_REVIEWS_VIEWED: "home_reviews_viewed",
  HOME_REVIEW_EXPANDED: "home_review_expanded",
  // Checkout (terms-of-service consent above the checkout button)
  CHECKOUT_TERMS_NOT_ACCEPTED: "checkout_terms_not_accepted",
  CHECKOUT_TERMS_ACCEPTED: "checkout_terms_accepted",
  // Login before preview (NEXT_PUBLIC_LOGIN_FOR_PREVIEW)
  LOGIN_FOR_PREVIEW_SHOWN: "login_for_preview_shown",
  LOGIN_FOR_PREVIEW_LOGIN_CLICKED: "login_for_preview_login_clicked",
  LOGIN_FOR_PREVIEW_WITHOUT_PREVIEW_CLICKED:
    "login_for_preview_without_preview_clicked",
  LOGIN_FOR_PREVIEW_DISMISSED: "login_for_preview_dismissed",
  CUSTOMER_LOGIN_RETURNED: "customer_login_returned",
  // General
  PURCHASE_COMPLETED: "purchase_completed",
  CART_ABANDONED: "cart_abandoned",
} as const;

export type AnalyticsEvent =
  (typeof ANALYTICS_EVENTS)[keyof typeof ANALYTICS_EVENTS];

export type ProductType = "booklet" | "frame";

/** Which preview quota the user hit when booklet_limit_reached fires. */
export type PreviewLimitType =
  | "preview_rate_limit"
  | "generation_rate_limit";

export type BookletSide = "bw" | "color";

export type BookUpsellProduct = "blanket" | "framed_art";

/** Where the customer clicked "continue to checkout". */
export type CheckoutSource = "cart_page" | "cart_drawer";

/** Why the login-for-preview modal opened. */
export type LoginForPreviewTrigger =
  | "continue_click"
  | "login_required_response"
  | "login_not_completed";

/** How the Shopify login came back to the upload page. */
export type CustomerLoginResult = "success" | "cancelled" | "failed" | "unavailable";

/** Where the crop editor was opened from. */
export type CropFlow = "upload_crop" | "upload_re_edit" | "replace";

export type EventProperties = {
  booklet_flow_started: { book_color: BookColor };
  booklet_upload_started: Record<string, never>;
  booklet_upload_completed: { image_count: number; book_flow?: string };
  booklet_bw_preview_viewed: Record<string, never>;
  booklet_color_preview_viewed: Record<string, never>;
  booklet_style_selected: { style_name: string };
  booklet_image_replaced: Record<string, never>;
  booklet_regenerated: { side: BookletSide };
  booklet_original_compared: { side: BookletSide; page: number };
  booklet_image_enlarged: {
    side: BookletSide;
    source: "zoom_button" | "image_click";
    page?: number;
  };
  booklet_limit_reached: { limit_type: PreviewLimitType };
  booklet_changes_exhausted: { changes_used: number };
  booklet_added_to_cart: { changes_used?: number };
  frame_flow_started: Record<string, never>;
  frame_upload_started: Record<string, never>;
  frame_upload_completed: { image_count: number };
  frame_preview_viewed: Record<string, never>;
  frame_style_selected: { style_name: string };
  frame_regenerated: Record<string, never>;
  frame_added_to_cart: Record<string, never>;
  book_upsell_shown: { product: BookUpsellProduct };
  book_upsell_added: { product: BookUpsellProduct; page?: number };
  book_upsell_removed: { product: BookUpsellProduct };
  crop_suggestion_result: {
    flow: CropFlow;
    outcome: "suggested" | "no_suggestion" | "failed";
    reason?: string;
    face_count: number;
  };
  crop_face_warning_shown: { flow: CropFlow };
  crop_saved: {
    flow: CropFlow;
    had_suggestion: boolean;
    adjusted: boolean;
    saved_despite_face_warning: boolean;
  };
  home_reviews_viewed: { review_count: number; highlight_count: number };
  home_review_expanded: { has_photo: boolean };
  /** Clicked checkout without ticking the terms checkbox (checkout blocked). */
  checkout_terms_not_accepted: { source: CheckoutSource };
  /** Ticked the terms checkbox; after_error = they had already been blocked. */
  checkout_terms_accepted: { source: CheckoutSource; after_error: boolean };
  login_for_preview_shown: { book_flow: string; trigger: LoginForPreviewTrigger };
  login_for_preview_login_clicked: { book_flow: string; photos_saved: boolean };
  login_for_preview_without_preview_clicked: { book_flow: string };
  login_for_preview_dismissed: { book_flow: string };
  /** Back on the upload page from Shopify login; photos_restored = draft found. */
  customer_login_returned: {
    result: CustomerLoginResult;
    book_flow: string;
    photos_restored: boolean;
  };
  purchase_completed: { product_type: ProductType; amount: number };
  cart_abandoned: Record<string, never>;
};

let initialized = false;

export function initMixpanel(): void {
  if (typeof window === "undefined" || initialized) {
    return;
  }

  const token = process.env.NEXT_PUBLIC_MIXPANEL_TOKEN;
  if (!token) {
    return;
  }

  const apiHost =
    process.env.NEXT_PUBLIC_MIXPANEL_API_HOST ?? "https://api.mixpanel.com";

  try {
    mixpanel.init(token, {
      debug: process.env.NODE_ENV === "development",
      track_pageview: true,
      persistence: "localStorage",
      api_host: apiHost,
    });
    initialized = true;
  } catch (error) {
    console.error("Mixpanel init failed:", error);
  }
}

export function getMixpanelDistinctId(): string | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  try {
    if (!initialized) {
      initMixpanel();
    }
    const distinctId = mixpanel.get_distinct_id?.();
    return typeof distinctId === "string" && distinctId.length > 0
      ? distinctId
      : undefined;
  } catch {
    return undefined;
  }
}

/** Attach Mixpanel identity to server-side preview API calls. */
export function withAnalyticsHeaders(init: RequestInit = {}): RequestInit {
  const distinctId = getMixpanelDistinctId();
  if (!distinctId) {
    return init;
  }

  const headers = new Headers(init.headers);
  headers.set("X-Mp-Distinct-Id", distinctId);
  return { ...init, headers };
}

export function registerPreviewSessionSuperProperties(sessionId: string): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (!initialized) {
      initMixpanel();
    }
    mixpanel.register({
      preview_session_id: sessionId,
      product_type: "booklet",
    });
  } catch (error) {
    console.error("Analytics register failed:", error);
  }
}

export function trackPageview(): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (!initialized) {
      initMixpanel();
    }
    mixpanel.track_pageview();
  } catch (error) {
    console.error("Analytics pageview failed:", error);
  }
}

export function track<E extends AnalyticsEvent>(
  event: E,
  properties?: EventProperties[E],
): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (!initialized) {
      initMixpanel();
    }
    mixpanel.track(event, properties);
  } catch (error) {
    console.error("Analytics track failed:", error);
  }
}
