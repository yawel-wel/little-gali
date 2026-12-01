"use client";

import type { CropState } from "@/components/mobile-image-editor";
import type { BookFlow } from "@/lib/preview-session/book-flow";

/**
 * Keeps the customer's cropped upload photos in the browser (IndexedDB) while
 * they go to the Shopify login page and back, so they don't have to upload again.
 * Nothing leaves the device. Drafts expire after DRAFT_MAX_AGE_MS.
 */

const DB_NAME = "little-gali-upload-draft";
const STORE_NAME = "drafts";
const DRAFT_KEY = "current";
const DRAFT_MAX_AGE_MS = 2 * 60 * 60 * 1000;

type StoredDraft = {
  bookFlow: BookFlow;
  savedAt: number;
  style: string;
  images: Blob[];
  originals: Array<Blob | null>;
  cropStates: Array<CropState | null>;
};

export type UploadDraft = {
  bookFlow: BookFlow;
  style: string;
  /** Fresh blob: URLs for the cropped photos. */
  imageUrls: string[];
  /** Fresh blob: URLs for the uncropped originals (null when unknown). */
  originalUrls: Array<string | null>;
  cropStates: Array<CropState | null>;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = run(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request.result as T);
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  } finally {
    db.close();
  }
}

async function urlToBlob(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not read photo (${response.status})`);
  }
  return response.blob();
}

export async function saveUploadDraft(input: {
  bookFlow: BookFlow;
  style: string;
  imageUrls: string[];
  originalUrls: Array<string | undefined>;
  cropStates: Array<CropState | undefined>;
}): Promise<void> {
  const images = await Promise.all(input.imageUrls.map(urlToBlob));
  const originals = await Promise.all(
    input.originalUrls.map(async (url) => {
      if (!url) return null;
      try {
        return await urlToBlob(url);
      } catch {
        return null;
      }
    }),
  );
  const draft: StoredDraft = {
    bookFlow: input.bookFlow,
    savedAt: Date.now(),
    style: input.style,
    images,
    originals,
    cropStates: input.cropStates.map((state) => state ?? null),
  };
  await withStore<IDBValidKey>("readwrite", (store) => store.put(draft, DRAFT_KEY));
}

/** Loads the saved draft for this book type and deletes it. Null if none / expired. */
export async function takeUploadDraft(bookFlow: BookFlow): Promise<UploadDraft | null> {
  const draft = await withStore<StoredDraft | undefined>("readonly", (store) =>
    store.get(DRAFT_KEY),
  );
  await clearUploadDraft();
  if (
    !draft ||
    draft.bookFlow !== bookFlow ||
    Date.now() - draft.savedAt > DRAFT_MAX_AGE_MS ||
    !Array.isArray(draft.images) ||
    draft.images.length === 0
  ) {
    return null;
  }
  return {
    bookFlow: draft.bookFlow,
    style: draft.style,
    imageUrls: draft.images.map((blob) => URL.createObjectURL(blob)),
    originalUrls: draft.originals.map((blob) => (blob ? URL.createObjectURL(blob) : null)),
    cropStates: draft.cropStates,
  };
}

export async function clearUploadDraft(): Promise<void> {
  try {
    await withStore<undefined>("readwrite", (store) => store.delete(DRAFT_KEY));
  } catch {
    // Nothing to clear, or IndexedDB unavailable.
  }
}
