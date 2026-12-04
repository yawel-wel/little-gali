import type { StyleType } from "@/components/style-selector";
import {
  allSlotsHaveColorForStyle,
  getColorCandidateForStyle,
  getDefaultColorStyle,
} from "./color-by-style";
import { effectiveChangeCreditsRemaining } from "./credits";
import { parseBookFlow } from "./book-flow";
import {
  normalizeDisplayOrder,
  sessionSlotCount,
  urlsInDisplayOrder,
} from "./display-order";
import { isPreviewLimitsBypassed } from "./preview-limits-bypass";
import type {
  PreviewGenerationStatus,
  PreviewSession,
  PreviewSessionPublicView,
  PreviewSlot,
} from "./types";
import { kvGet, kvSet } from "./kv";
import { reportError } from "@/lib/report-error";
import { PREVIEW_SESSION_TTL_SECONDS, previewSessionKey } from "./redis";

/** Serverless kills can leave colorInFlight=true forever; clear after this window. */
const STALE_COLOR_IN_FLIGHT_MS = 4 * 60 * 1000;

function resolveSessionColorStyle(
  style: StyleType | undefined | null,
): StyleType {
  if (
    style === "pencil" ||
    style === "cartoon" ||
    style === "watercolor" ||
    style === "pens"
  ) {
    return style;
  }
  return getDefaultColorStyle();
}

/**
 * Clears colorInFlight flags left behind when a generate-color worker is killed
 * (timeout) before it can finish. Returns true when the session was mutated.
 */
export function clearStaleColorInFlight(session: PreviewSession): boolean {
  const hasInFlight = session.slots.some((slot) => slot.colorInFlight);
  if (!hasInFlight) {
    return false;
  }
  const updatedAtMs = Date.parse(session.updatedAt);
  if (!Number.isFinite(updatedAtMs)) {
    return false;
  }
  if (Date.now() - updatedAtMs < STALE_COLOR_IN_FLIGHT_MS) {
    return false;
  }
  let cleared = false;
  for (const slot of session.slots) {
    if (slot.colorInFlight) {
      slot.colorInFlight = false;
      cleared = true;
    }
  }
  return cleared;
}

export function createEmptySlots(originalUrls: string[]): PreviewSlot[] {
  return originalUrls.map((originalUrl) => ({
    originalUrl,
    candidates: [],
    inFlight: false,
  }));
}

export function createStartingSlots(originalUrls: string[]): PreviewSlot[] {
  return originalUrls.map((originalUrl) => ({
    originalUrl,
    candidates: [],
    inFlight: true,
  }));
}

export function createPendingSlots(count = 5): PreviewSlot[] {
  return Array.from({ length: count }, () => ({
    originalUrl: "",
    candidates: [],
    inFlight: true,
  }));
}

export async function savePreviewSession(session: PreviewSession): Promise<void> {
  session.updatedAt = new Date().toISOString();
  await kvSet(previewSessionKey(session.id), session, {
    ex: PREVIEW_SESSION_TTL_SECONDS,
  });
}

function ensureColorCandidatesPersisted(slot: PreviewSlot): void {
  if (slot.colorPreview?.kind !== "color") {
    return;
  }
  const existing = slot.colorCandidates ?? [];
  if (!existing.some((candidate) => candidate.id === slot.colorPreview?.id)) {
    slot.colorCandidates = [...existing, slot.colorPreview];
  }
}

export async function loadPreviewSession(
  sessionId: string,
): Promise<PreviewSession | null> {
  const data = await kvGet<PreviewSession>(previewSessionKey(sessionId));
  if (!data) {
    return null;
  }
  for (const slot of data.slots) {
    ensureColorCandidatesPersisted(slot);
  }
  return data;
}

/**
 * For the cart's prompt-version attributes only: never throws, since a missing prompt
 * version must not block adding to cart.
 */
export async function loadPreviewSessionForPromptVersions(
  sessionId: string | undefined,
): Promise<PreviewSession | null> {
  if (!sessionId) return null;
  try {
    return await loadPreviewSession(sessionId);
  } catch (error) {
    reportError("Loading preview session for prompt versions failed", error, {
      area: "cart",
      sessionId,
    });
    return null;
  }
}

/** Mark a soft-book preview as ordered so it no longer shows in resume lists. */
export async function markPreviewSessionCartAdded(
  sessionId: string | undefined | null,
): Promise<void> {
  if (!sessionId || typeof sessionId !== "string") {
    return;
  }
  const session = await loadPreviewSession(sessionId);
  if (!session || session.phase === "cart_added") {
    return;
  }
  session.phase = "cart_added";
  await savePreviewSession(session);
}

function getColorCandidates(slot: PreviewSlot): PreviewSlot["colorCandidates"] {
  const colorCandidates =
    slot.colorCandidates?.filter((candidate) => candidate.kind === "color") ??
    [];
  if (
    slot.colorPreview &&
    !colorCandidates.some((candidate) => candidate.id === slot.colorPreview?.id)
  ) {
    return [...colorCandidates, slot.colorPreview];
  }
  return colorCandidates;
}

function slotHasBwResult(slot: PreviewSlot): boolean {
  const active = slot.candidates.find(
    (candidate) =>
      candidate.kind === "bw" && candidate.id === slot.activeCandidateId,
  );
  return Boolean(active?.previewUrl || active?.error);
}

export function slotHasSuccessfulBw(slot: PreviewSlot): boolean {
  const active = slot.candidates.find(
    (candidate) =>
      candidate.kind === "bw" && candidate.id === slot.activeCandidateId,
  );
  return Boolean(active?.previewUrl && !active.error);
}

export function allSlotsHaveSuccessfulBw(session: PreviewSession): boolean {
  return session.slots.every(slotHasSuccessfulBw);
}

export function resolveGenerationStatus(
  session: PreviewSession,
): PreviewGenerationStatus {
  if (session.generationStatus) {
    return session.generationStatus;
  }
  const allBwDone = session.slots.every(slotHasBwResult);
  if (allBwDone) {
    return "complete";
  }
  if (
    session.slots.some((slot) => slot.inFlight || slot.colorInFlight)
  ) {
    return "running";
  }
  return "not_started";
}

export function toPublicView(session: PreviewSession): PreviewSessionPublicView {
  const bookFlow = parseBookFlow(session.bookFlow);
  const isColorful = bookFlow === "colorful";
  const inBwReview = !isColorful && session.phase === "bw_review";
  const inColorPhase =
    isColorful ||
    session.phase === "bw_approved" ||
    session.phase === "style_selected";
  const generationStatus = resolveGenerationStatus(session);
  const allSlotsReady = session.slots.every((slot) => {
    if (isColorful) {
      return Boolean(
        slot.colorPreview?.previewUrl || slot.colorPreview?.error,
      );
    }
    const active = slot.candidates.find(
      (candidate) =>
        candidate.kind === "bw" && candidate.id === slot.activeCandidateId,
    );
    return Boolean(active?.previewUrl || active?.error);
  });
  const noBwInFlight = session.slots.every((slot) => !slot.inFlight);
  const noColorInFlight = session.slots.every((slot) => !slot.colorInFlight);
  const hasCredits =
    isPreviewLimitsBypassed() ||
    effectiveChangeCreditsRemaining(session) > 0;

  return {
    id: session.id,
    updatedAt: session.updatedAt,
    phase: session.phase,
    generationStatus,
    bookFlow,
    displayOrder: normalizeDisplayOrder(
      session.displayOrder,
      sessionSlotCount(session),
    ),
    changeCreditsRemaining: effectiveChangeCreditsRemaining(session),
    regenerateCount: session.regenerateCount ?? 0,
    slots: session.slots.map((slot, index) => ({
      index,
      originalUrl: slot.originalUrl,
      activeCandidateId: slot.activeCandidateId,
      inFlight: slot.inFlight,
      candidates: slot.candidates.filter((candidate) => candidate.kind === "bw"),
      colorCandidates: getColorCandidates(slot),
      colorPreview: slot.colorPreview,
      colorInFlight: Boolean(slot.colorInFlight),
    })),
    selectedColorStyle:
      isColorful && session.selectedColorStyle === "colorful"
        ? getDefaultColorStyle()
        : session.selectedColorStyle,
    pendingColorRegenSlotIndexes: session.pendingColorRegenSlotIndexes ?? [],
    frozenStyleStripThumbnails: session.frozenStyleStripThumbnails,
    initializationError: session.initializationError,
    canRegenerate:
      !isColorful &&
      inColorPhase &&
      noBwInFlight &&
      hasCredits &&
      session.slots.some(slotHasSuccessfulBw),
    // Per-slot rules (busy slot, prohibited photo) are checked by the replace route.
    canReplace:
      inColorPhase &&
      session.phase !== "cart_added" &&
      hasCredits,
    canApproveBw:
      inBwReview &&
      noBwInFlight &&
      allSlotsReady &&
      session.slots.every(slotHasSuccessfulBw),
    canStartBw:
      !isColorful &&
      inColorPhase &&
      session.phase !== "cart_added" &&
      !allSlotsHaveSuccessfulBw(session),
    canRegenerateColor: inColorPhase && noColorInFlight && hasCredits,
    canSelectStyle: inColorPhase && generationStatus === "complete",
    canAddToCart:
      inColorPhase &&
      session.phase !== "cart_added" &&
      (isColorful
        ? // Ready for the selected style even if another style is still generating.
          allSlotsHaveColorForStyle(
            session,
            resolveSessionColorStyle(session.selectedColorStyle),
          )
        : noColorInFlight &&
          generationStatus === "complete" &&
          allSlotsHaveSuccessfulBw(session)),
  };
}

export function getSelectedOriginalUrls(session: PreviewSession): string[] {
  return urlsInDisplayOrder(session, (slot) => slot.originalUrl);
}

export function getSelectedGeneratedBwUrls(session: PreviewSession): string[] {
  return urlsInDisplayOrder(session, (slot) => {
    const active = slot.candidates.find(
      (candidate) =>
        candidate.kind === "bw" && candidate.id === slot.activeCandidateId,
    );
    if (!active?.cleanUrl) {
      throw new Error(`Missing selected B&W output for slot`);
    }
    return active.cleanUrl;
  });
}

export function getSelectedGeneratedColorUrls(
  session: PreviewSession,
  style: StyleType,
): string[] {
  return urlsInDisplayOrder(session, (slot) => {
    const active = getColorCandidateForStyle(slot, style);
    if (!active?.cleanUrl) {
      throw new Error(`Missing selected color output for slot`);
    }
    return active.cleanUrl;
  });
}
