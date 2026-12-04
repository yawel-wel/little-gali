import type { StyleType } from "@/components/style-selector";
import { analyticsContextFromSession } from "@/lib/analytics-context";
import { trackGenerationStepDuration } from "@/lib/analytics-server";
import { parseBookFlow } from "./book-flow";
import { uploadFileToCloudinaryPublicId } from "./cloudinary";
import {
  nextBwVersion,
  nextColorVersionForStyle,
  versionedInputPublicId,
} from "./cloudinary-paths";
import {
  appendSlotColorCandidate,
  buildColorPreview,
} from "./color-generation-runner";
import { buildCandidate } from "./generation-runner";
import { loadPreviewSession, savePreviewSession } from "./store";
import type { PreviewCandidate, PreviewSession, PreviewSlot } from "./types";

export type ReplaceSlotSides = { bw: boolean; color: boolean };

export type ReplaceSlotResult = {
  session: PreviewSession;
  sides: ReplaceSlotSides;
  bwCandidate?: PreviewCandidate;
  colorCandidate?: PreviewCandidate;
};

/**
 * Which sides a replaced photo is generated for:
 * - colorful book: color only (there is no B&W side);
 * - classic book, B&W already made for this page: both sides;
 * - classic book, B&W not started yet: color only. The new photo becomes the
 *   slot's original, so the B&W run later uses it.
 */
export function resolveReplaceSides(
  session: PreviewSession,
  slotIndex: number,
): ReplaceSlotSides {
  if (parseBookFlow(session.bookFlow) === "colorful") {
    return { bw: false, color: true };
  }
  const slot = session.slots[slotIndex];
  const bwStarted = Boolean(
    slot?.candidates.some((candidate) => candidate.kind === "bw"),
  );
  return { bw: bwStarted, color: true };
}

function slotCandidateIds(slot: PreviewSlot): Set<string> {
  const ids = new Set<string>();
  for (const candidate of slot.candidates) ids.add(candidate.id);
  for (const candidate of slot.colorCandidates ?? []) ids.add(candidate.id);
  if (slot.colorPreview) ids.add(slot.colorPreview.id);
  return ids;
}

/**
 * Moves the images made from the replaced photo out of the slot. They stay in
 * `replacedCandidates` (data, and so their storage keys are never reused) but
 * are no longer shown, selectable or sent to the cart.
 */
function archiveReplacedCandidates(slot: PreviewSlot, ids: Set<string>): void {
  const archived: PreviewCandidate[] = [];
  const seen = new Set<string>();
  const take = (candidate: PreviewCandidate) => {
    if (ids.has(candidate.id) && !seen.has(candidate.id)) {
      seen.add(candidate.id);
      archived.push(candidate);
    }
  };
  slot.candidates.forEach(take);
  (slot.colorCandidates ?? []).forEach(take);
  if (slot.colorPreview) take(slot.colorPreview);
  if (archived.length === 0) {
    return;
  }

  slot.replacedCandidates = [...(slot.replacedCandidates ?? []), ...archived];
  slot.candidates = slot.candidates.filter((candidate) => !ids.has(candidate.id));
  if (slot.activeCandidateId && ids.has(slot.activeCandidateId)) {
    slot.activeCandidateId = undefined;
  }
  slot.colorCandidates = (slot.colorCandidates ?? []).filter(
    (candidate) => !ids.has(candidate.id),
  );
  if (slot.colorPreview && ids.has(slot.colorPreview.id)) {
    slot.colorPreview = undefined;
  }
}

/**
 * Replaces one page's photo with an already-cropped upload and generates the
 * new images (see resolveReplaceSides). The old images stay visible until the
 * new ones are saved, so the page never falls back to the full-page loader.
 * Paid: one Gemini call per generated side. Credits are handled by the caller.
 */
export async function replaceSlotPhotoAndGenerate(input: {
  session: PreviewSession;
  slotIndex: number;
  file: File;
  style: StyleType;
  idempotencyKey: string;
}): Promise<ReplaceSlotResult> {
  const { session, slotIndex, file, style, idempotencyKey } = input;
  const slot = session.slots[slotIndex];
  if (!slot) {
    throw new Error("Invalid slot index");
  }

  const sides = resolveReplaceSides(session, slotIndex);
  const replacedIds = slotCandidateIds(slot);
  const previous = {
    originalUrl: slot.originalUrl,
    originalPublicId: slot.originalPublicId,
    inputVersion: slot.inputVersion,
    replacedOriginalUrls: slot.replacedOriginalUrls,
  };

  const nextInputVersion = (slot.inputVersion ?? 1) + 1;
  const upload = await uploadFileToCloudinaryPublicId(
    file,
    versionedInputPublicId(session.id, slotIndex, nextInputVersion),
  );

  if (slot.originalUrl) {
    slot.replacedOriginalUrls = [
      ...(slot.replacedOriginalUrls ?? []),
      slot.originalUrl,
    ];
  }
  slot.originalUrl = upload.secureUrl;
  slot.originalPublicId = upload.publicId;
  slot.inputVersion = nextInputVersion;
  slot.pendingIdempotencyKey = idempotencyKey;
  if (sides.bw) {
    slot.inFlight = true;
  }
  slot.colorInFlight = true;
  const bwVersion = nextBwVersion(slot);
  const colorVersion = nextColorVersionForStyle(slot, style);
  await savePreviewSession(session);

  const startedAt = Date.now();
  try {
    const [bwCandidate, colorCandidate] = await Promise.all([
      sides.bw
        ? buildCandidate(
            session.id,
            slotIndex,
            upload.secureUrl,
            bwVersion,
            "replace",
          )
        : Promise.resolve(undefined),
      buildColorPreview(
        session.id,
        slotIndex,
        upload.secureUrl,
        style,
        colorVersion,
        "replace",
      ),
    ]);

    // Other requests may have saved in the meantime (e.g. B&W started).
    const latest = await loadPreviewSession(session.id);
    const latestSlot = latest?.slots[slotIndex];
    if (!latest || !latestSlot) {
      throw new Error("Preview session not found after replace");
    }

    archiveReplacedCandidates(latestSlot, replacedIds);
    if (bwCandidate) {
      latestSlot.candidates.push(bwCandidate);
      latestSlot.activeCandidateId = bwCandidate.id;
      latestSlot.nextBwVersion = bwVersion + 1;
    }
    if (sides.bw) {
      latestSlot.inFlight = false;
    }
    if (colorCandidate) {
      appendSlotColorCandidate(latestSlot, colorCandidate, true);
    }
    latestSlot.colorInFlight = false;
    latestSlot.pendingIdempotencyKey = undefined;

    const results = [bwCandidate, colorCandidate].filter(
      (candidate): candidate is PreviewCandidate => Boolean(candidate),
    );
    trackGenerationStepDuration({
      generation_type: "booklet_regen",
      startedAt,
      results,
      context: analyticsContextFromSession(latest),
    });

    await savePreviewSession(latest);
    return {
      session: latest,
      sides,
      bwCandidate,
      colorCandidate: colorCandidate ?? undefined,
    };
  } catch (error) {
    // Infra failure (storage, Redis). Gemini refusals/errors come back as
    // candidates with `error` and do not land here. Put the old photo back so
    // the page keeps matching its images.
    const latest = await loadPreviewSession(session.id);
    const latestSlot = latest?.slots[slotIndex];
    if (latest && latestSlot) {
      if (latestSlot.originalUrl === upload.secureUrl) {
        latestSlot.originalUrl = previous.originalUrl;
        latestSlot.originalPublicId = previous.originalPublicId;
        latestSlot.inputVersion = previous.inputVersion;
        latestSlot.replacedOriginalUrls = previous.replacedOriginalUrls;
      }
      if (sides.bw) {
        latestSlot.inFlight = false;
      }
      latestSlot.colorInFlight = false;
      latestSlot.pendingIdempotencyKey = undefined;
      await savePreviewSession(latest);
    }
    throw error;
  }
}
