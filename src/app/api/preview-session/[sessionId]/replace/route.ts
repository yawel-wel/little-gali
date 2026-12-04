import * as Sentry from "@sentry/nextjs";
import { NextRequest, NextResponse } from "next/server";
import { isAllowedUploadImageType } from "@/lib/allowed-image-types";
import { assertGenerationRateLimit } from "@/lib/rate-limit/generation-limiter";
import { requirePreviewSession } from "@/lib/preview-session/auth";
import { isAllowedCloudinaryUrl } from "@/lib/preview-session/cloudinary";
import {
  readIdempotentResponse,
  writeIdempotentResponse,
} from "@/lib/preview-session/idempotency";
import { logPreviewImageReplaced } from "@/lib/preview-session/generation-log";
import {
  consumeChangeCreditForResult,
  hasChangeCredits,
  slotHasProhibitedContentForReplace,
} from "@/lib/preview-session/credits";
import { logPreviewApiOperation } from "@/lib/preview-session/generation-log";
import { savePreviewSession, toPublicView } from "@/lib/preview-session/store";
import type { StyleType } from "@/components/style-selector";
import { parseBookFlow } from "@/lib/preview-session/book-flow";
import {
  getDefaultColorStyle,
  getPreviewColorStyles,
} from "@/lib/preview-session/color-by-style";
import { replaceSlotPhotoAndGenerate } from "@/lib/preview-session/replace-slot";
import type { PreviewSession } from "@/lib/preview-session/types";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await context.params;
  const generationLimit = await assertGenerationRateLimit(sessionId);
  if (generationLimit) {
    return generationLimit;
  }

  const auth = await requirePreviewSession(sessionId);
  if (auth instanceof NextResponse) return auth;

  const contentType = request.headers.get("content-type") ?? "";
  let slotIndex: number | undefined;
  let originalUrl: string | undefined;
  let replacementFile: File | undefined;
  let idempotencyKey: string | undefined;
  let requestedSide: string | undefined;
  let requestedStyle: string | undefined;

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const slotIndexValue = formData.get("slotIndex");
    slotIndex =
      typeof slotIndexValue === "string" ? Number(slotIndexValue) : undefined;
    const fileValue = formData.get("image");
    replacementFile = fileValue instanceof File ? fileValue : undefined;
    const idempotencyValue = formData.get("idempotencyKey");
    idempotencyKey =
      typeof idempotencyValue === "string" ? idempotencyValue : undefined;
    const sideValue = formData.get("side");
    requestedSide = typeof sideValue === "string" ? sideValue : undefined;
    const styleValue = formData.get("style");
    requestedStyle = typeof styleValue === "string" ? styleValue : undefined;
  } else {
    const body = (await request.json()) as {
      slotIndex?: number;
      originalUrl?: string;
      idempotencyKey?: string;
    };
    slotIndex = body.slotIndex;
    originalUrl = body.originalUrl;
    idempotencyKey = body.idempotencyKey;
  }

  const maxSlotIndex = Math.max(0, auth.session.slots.length - 1);
  if (
    typeof slotIndex !== "number" ||
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex > maxSlotIndex ||
    (!originalUrl && !replacementFile) ||
    !idempotencyKey
  ) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (originalUrl && !isAllowedCloudinaryUrl(originalUrl)) {
    return NextResponse.json({ error: "Invalid image URL" }, { status: 400 });
  }

  if (replacementFile && !isAllowedUploadImageType(replacementFile)) {
    return NextResponse.json(
      { error: "Only JPG and PNG images are allowed" },
      { status: 400 },
    );
  }

  const cached = await readIdempotentResponse(sessionId, idempotencyKey);
  if (cached) {
    return NextResponse.json({ session: cached });
  }

  return replaceAnySlot({
    session: auth.session,
    slotIndex,
    replacementFile,
    idempotencyKey,
    requestedSide,
    requestedStyle,
  });
}

/**
 * "Replace photo" on any generated page.
 * Generates color, plus B&W when this page's B&W was already made (classic).
 * Takes one change credit unless the old photo was refused by Gemini, and not
 * when the side the customer was viewing failed with a free (retryable) error.
 */
async function replaceAnySlot(input: {
  session: PreviewSession;
  slotIndex: number;
  replacementFile: File | undefined;
  idempotencyKey: string;
  requestedSide?: string;
  requestedStyle?: string;
}) {
  const { session, slotIndex, replacementFile, idempotencyKey } = input;
  const sessionId = session.id;

  if (!replacementFile) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const isColorful = parseBookFlow(session.bookFlow) === "colorful";
  if (
    session.phase === "cart_added" ||
    (!isColorful && session.phase === "bw_review")
  ) {
    return NextResponse.json(
      { error: "Replacing photos is not available right now" },
      { status: 409 },
    );
  }

  const allowedStyles: StyleType[] = [...getPreviewColorStyles()];
  const style = allowedStyles.includes(input.requestedStyle as StyleType)
    ? (input.requestedStyle as StyleType)
    : allowedStyles.includes(session.selectedColorStyle as StyleType)
      ? (session.selectedColorStyle as StyleType)
      : getDefaultColorStyle();

  const slot = session.slots[slotIndex];
  if (!slot || slot.inFlight || slot.colorInFlight) {
    return NextResponse.json({ error: "Slot is busy" }, { status: 409 });
  }

  const fixingProhibited = slotHasProhibitedContentForReplace(
    session,
    slotIndex,
    style,
  );
  if (!fixingProhibited && !hasChangeCredits(session)) {
    return NextResponse.json(
      { error: "No change credits remaining" },
      { status: 403 },
    );
  }

  Sentry.setUser({ id: sessionId });
  Sentry.setTag("sessionId", sessionId);
  const slotTag = String(slotIndex);
  const startedAt = Date.now();
  const requestedSide = input.requestedSide === "bw" ? "bw" : "color";
  Sentry.metrics.count("image_replacement_started", 1, {
    attributes: { sessionId, slot: slotTag },
  });
  logPreviewApiOperation("image_replacement", "started", {
    sessionId,
    slot: slotIndex,
    trigger: "replace",
    side: requestedSide,
    style,
  });

  try {
    const result = await replaceSlotPhotoAndGenerate({
      session,
      slotIndex,
      file: replacementFile,
      style,
      idempotencyKey,
    });
    const updated = result.session;

    // Credit follows the side the customer was looking at.
    const targetCandidate =
      requestedSide === "bw" && result.sides.bw
        ? result.bwCandidate
        : result.colorCandidate;
    if (!fixingProhibited) {
      consumeChangeCreditForResult(updated, targetCandidate?.error);
      await savePreviewSession(updated);
    }

    const activeSlot = updated.slots[slotIndex];
    if (targetCandidate?.previewUrl) {
      logPreviewImageReplaced({
        sessionId,
        slot: slotIndex,
        inputVersion: activeSlot?.inputVersion,
        candidateId: targetCandidate.id,
      });
    }
    const view = toPublicView(updated);
    await writeIdempotentResponse(sessionId, idempotencyKey, view);

    const durationMs = Date.now() - startedAt;
    logPreviewApiOperation(
      "image_replacement",
      "completed",
      { sessionId, slot: slotIndex, trigger: "replace", side: requestedSide, style },
      {
        durationMs,
        generatedBw: result.sides.bw,
        generatedColor: result.sides.color,
        fixingProhibited,
        generationSucceeded: Boolean(targetCandidate?.previewUrl),
        errorCode: targetCandidate?.error?.code,
      },
    );
    Sentry.metrics.count("image_replacement_completed", 1, {
      attributes: { sessionId, slot: slotTag },
    });
    Sentry.metrics.distribution("image_replacement_duration_ms", durationMs, {
      attributes: { sessionId },
    });

    return NextResponse.json({ session: view });
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const errorMessage = error instanceof Error ? error.message : String(error);
    logPreviewApiOperation(
      "image_replacement",
      "failed",
      { sessionId, slot: slotIndex, trigger: "replace", side: requestedSide, style },
      { durationMs, errorMessage },
    );
    Sentry.captureException(error, {
      tags: { sessionId, slot: slotTag, event: "image_replacement_failed" },
      extra: { sessionId, slot: slotTag, durationMs },
    });
    Sentry.metrics.count("image_replacement_failed", 1, {
      attributes: { sessionId, slot: slotTag },
    });
    throw error;
  }
}
