import type { StyleType } from "@/components/style-selector";
import type { BookFlow } from "./book-flow";

export type PreviewPhase =
  | "bw_review"
  | "bw_approved"
  | "style_selected"
  | "cart_added";

export type PreviewGenerationStatus =
  | "not_started"
  | "running"
  | "complete"
  | "failed";

export type GenerationErrorCode =
  | "safety"
  | "timeout"
  | "generic"
  | "prohibited_content";

export interface GenerationError {
  code: GenerationErrorCode;
  message: string;
}

export interface PreviewCandidate {
  id: string;
  kind: "bw" | "color";
  style?: StyleType;
  sourceUrl: string;
  version?: number;
  cleanUrl?: string;
  cleanPublicId?: string;
  previewUrl?: string;
  previewPublicId?: string;
  /** Incremented on each crop when stored at a revision-specific public id. */
  cropRevision?: number;
  createdAt: string;
  error?: GenerationError;
  /** Fingerprint of the prompt + model it was generated with (promptFingerprint). */
  promptVersion?: string;
}

export interface PreviewSlot {
  originalUrl: string;
  originalPublicId?: string;
  inputVersion?: number;
  nextBwVersion?: number;
  nextColorVersion?: number;
  candidates: PreviewCandidate[];
  activeCandidateId?: string;
  inFlight: boolean;
  pendingIdempotencyKey?: string;
  colorCandidates?: PreviewCandidate[];
  colorPreview?: PreviewCandidate;
  colorInFlight?: boolean;
  /** Photos the customer replaced on this page (oldest first). Kept for data, never shown. */
  replacedOriginalUrls?: string[];
  /**
   * B&W and color images made from replaced photos. Kept for data and so new
   * versions never reuse their storage keys; never shown or sent to the cart.
   */
  replacedCandidates?: PreviewCandidate[];
}

export type FrozenStyleStripThumbnail = {
  previewUrl: string;
  candidateId?: string;
};

export interface PreviewSession {
  id: string;
  phase: PreviewPhase;
  generationStatus: PreviewGenerationStatus;
  /** classic = 5 B&W+color; colorful = 9 color-only. Defaults to classic. */
  bookFlow?: BookFlow;
  /** Book page order on preview/cart; slot indices refer to fixed Cloudinary/upload slots. */
  displayOrder?: number[];
  changeCreditsRemaining: number;
  /** Explicit Regenerate clicks (B&W and color). Free retries after a failed generation are not counted. */
  regenerateCount?: number;
  slots: PreviewSlot[];
  selectedColorStyle?: StyleType;
  /** Slots awaiting all-styles color regen when user opens the color tab. */
  pendingColorRegenSlotIndexes?: number[];
  /** Slot-0 style strip thumbs frozen after initial pipeline (unchanged on slot-0 replace). */
  frozenStyleStripThumbnails?: Partial<
    Record<StyleType, FrozenStyleStripThumbnail>
  >;
  initializationError?: string;
  createdAt: string;
  updatedAt: string;
  clientIpHash?: string;
  /** Browser Mixpanel distinct_id, captured on upload for server-side events. */
  mixpanelDistinctId?: string;
  /**
   * Ops: set to true in KV for one full support reset (credits + rate limits).
   * See support-bypass.ts.
   */
  supportAllowNextPreviewRound?: boolean;
  /** Set automatically when support round is applied; ops need not set manually. */
  supportGenerationBypassCallsRemaining?: number;
  /** Legacy one-off: bypass 24h full preview limit on next upload. */
  supportAllowFullGeneration?: boolean;
  /** Legacy one-off: bypass technical generation limit on next API call. */
  supportAllowGeneration?: boolean;
}

export interface PreviewSessionPublicView {
  id: string;
  updatedAt: string;
  phase: PreviewPhase;
  generationStatus: PreviewGenerationStatus;
  bookFlow: BookFlow;
  displayOrder: number[];
  changeCreditsRemaining: number;
  regenerateCount: number;
  slots: Array<{
    index: number;
    originalUrl: string;
    activeCandidateId?: string;
    inFlight: boolean;
    candidates: PreviewCandidate[];
    colorCandidates?: PreviewCandidate[];
    colorPreview?: PreviewCandidate;
    colorInFlight: boolean;
  }>;
  selectedColorStyle?: StyleType;
  pendingColorRegenSlotIndexes?: number[];
  frozenStyleStripThumbnails?: Partial<
    Record<StyleType, FrozenStyleStripThumbnail>
  >;
  initializationError?: string;
  canRegenerate: boolean;
  canReplace: boolean;
  canApproveBw: boolean;
  /** Classic: color is ready and B&W has not finished yet (user may start it). */
  canStartBw: boolean;
  canRegenerateColor: boolean;
  canSelectStyle: boolean;
  canAddToCart: boolean;
}

export interface PreviewStyleSelectionBody {
  style: StyleType;
}
