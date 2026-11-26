"use client";

import { useState } from "react";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCart } from "@/lib/CartContext";
import type { CartItem } from "@/lib/CartContext";
import {
  BOOK_COLOR_LABEL_KEYS,
  BOOK_COLOR_SWATCHES,
  type BookColor,
} from "@/lib/book-color";
import { ShoppingCart, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/lib/LanguageContext";
import Button from "@mui/material/Button";
import { trackInitiateCheckout } from "@/lib/meta-pixel-events";
import { ANALYTICS_EVENTS, track } from "@/lib/analytics";
import { TermsConsentCheckbox } from "@/components/terms-consent-checkbox";
import { CartItemGeneratedAvatars } from "@/components/cart-item-generated-avatars";
import { FramedArtFrameMockup } from "@/components/framed-art-frame-mockup";
import { QuantityControls } from "@/components/quantity-controls";
import { CartLineItemHeader } from "@/components/cart-line-item-header";
import { CartLineItemDetails } from "@/components/cart-line-item-details";
import { getCartItemAvatarPreview } from "@/lib/cart-item-preview-urls";
import { getCartItemLinePricing } from "@/lib/cart-line-pricing";
import { giftMessageFromCartNote } from "@/lib/shopify/cart-gift-note";
import {
  BLANKET_PATTERN_LABEL_KEYS,
  BLANKET_SWATCH_IMAGES,
} from "@/lib/blanket";
import Image from "next/image";

function getLineId(item: CartItem): string {
  return item.lineId || item.id;
}

function getStyleLabel(
  style: CartItem["style"],
  t: (key: string) => string,
): string | undefined {
  if (style === "pens" || !style) return undefined;
  if (style === "cartoon") return t("cart.style.cartoon");
  if (style === "pencil") return t("cart.style.pencil");
  if (style === "watercolor") return t("cart.style.watercolor");
  if (style === "colorful") return t("cart.style.colorful");
  return t("cart.style.cartoon");
}

function getBookTypeLabel(
  bookFlow: CartItem["bookFlow"],
  t: (key: string) => string,
): string | undefined {
  if (bookFlow === "colorful") return t("cart.type.colorful");
  if (bookFlow === "classic") return t("cart.type.classic");
  return undefined;
}

function getBookColorDisplay(
  bookColor: BookColor | undefined,
  t: (key: string) => string,
): { label?: string; swatch?: string } {
  if (!bookColor) {
    return {};
  }
  return {
    label: t(BOOK_COLOR_LABEL_KEYS[bookColor]),
    swatch: BOOK_COLOR_SWATCHES[bookColor],
  };
}

export function CartDrawer() {
  const {
    cart,
    isLoading,
    removeFromCart,
    updateQuantity,
    resetCart,
    updateCartNote,
    isCartOpen,
    setCartOpen,
  } = useCart();
  const { t, locale } = useLanguage();
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [itemToRemove, setItemToRemove] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [isResettingCart, setIsResettingCart] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTermsError, setShowTermsError] = useState(false);
  const router = useRouter();

  const handleRemoveClick = (lineId: string) => {
    setItemToRemove(lineId);
    setRemoveError(null);
    setShowConfirmDialog(true);
  };

  const handleConfirmRemove = async () => {
    if (!itemToRemove) return;

    setBusyLineId(itemToRemove);
    setShowConfirmDialog(false);
    setRemoveError(null);
    try {
      await removeFromCart([itemToRemove]);
    } catch (error) {
      console.error("Error removing item:", error);
      setRemoveError(
        error instanceof Error ? error.message : t("cart.removeFailed"),
      );
    } finally {
      setBusyLineId(null);
      setItemToRemove(null);
    }
  };

  const handleQuantityChange = async (lineId: string, nextQuantity: number) => {
    setBusyLineId(lineId);
    try {
      await updateQuantity(lineId, nextQuantity);
    } catch (error) {
      console.error("Error updating quantity:", error);
    } finally {
      setBusyLineId(null);
    }
  };

  const adjustQuantity = (lineId: string, delta: number) => {
    const item = cart?.items.find((i) => getLineId(i) === lineId);
    if (!item) return;
    const current = item.quantity > 0 ? item.quantity : 1;
    const next = current + delta;
    if (next < 1) return;
    void handleQuantityChange(lineId, next);
  };

  const renderQuantityControls = (item: CartItem) => {
    const lineId = getLineId(item);
    const quantity = item.quantity > 0 ? item.quantity : 1;
    const isBusy = busyLineId === lineId;

    return (
      <QuantityControls
        quantity={quantity}
        disabled={isBusy}
        onIncrease={() => adjustQuantity(lineId, 1)}
        onDecrease={() => adjustQuantity(lineId, -1)}
        onDelete={() => handleRemoveClick(lineId)}
      />
    );
  };

  const handleCancelRemove = () => {
    setShowConfirmDialog(false);
    setItemToRemove(null);
  };

  const handleAcceptedTermsChange = (checked: boolean) => {
    setAcceptedTerms(checked);
    if (checked) {
      track(ANALYTICS_EVENTS.CHECKOUT_TERMS_ACCEPTED, {
        source: "cart_drawer",
        after_error: showTermsError,
      });
      setShowTermsError(false);
    }
  };

  const handleCheckout = async () => {
    if (!cart?.id) {
      return;
    }

    if (!acceptedTerms) {
      setShowTermsError(true);
      track(ANALYTICS_EVENTS.CHECKOUT_TERMS_NOT_ACCEPTED, {
        source: "cart_drawer",
      });
      return;
    }

    setIsCheckingOut(true);
    try {
      const checkoutUrl = await updateCartNote(
        giftMessageFromCartNote(cart.note),
      );

      try {
        const totalValue = cart.totalAmount ? parseFloat(cart.totalAmount) : 0;
        trackInitiateCheckout(totalValue, cart.totalQuantity);
      } catch (err) {
        console.error("Error tracking InitiateCheckout:", err);
      }

      window.location.href = checkoutUrl;
    } catch (error) {
      console.error("Error proceeding to checkout:", error);
      setIsCheckingOut(false);
    }
  };

  const cartItemCount = cart?.totalQuantity || 0;

  // Prefer showing known items over a full-drawer spinner while a refresh runs.
  const showDrawerSpinner = isLoading && !(cart?.items?.length);
  const isCheckoutBusy = busyLineId !== null;
  const canCheckout = Boolean(cart?.checkoutUrl);

  return (
    <Sheet open={isCartOpen} onOpenChange={setCartOpen}>
      <SheetTrigger asChild>
        <Button
          variant="text"
          color="primary"
          className="relative cursor-pointer hover:bg-transparent min-w-0 p-0"
          sx={{
            minWidth: 0,
            padding: 0,
            borderRadius: "9999px",
            color: "#693430",
            "&:hover": { backgroundColor: "transparent", opacity: 0.7 },
          }}
        >
          <ShoppingCart className="h-6 w-6" style={{ color: "#693430" }} />
          {cartItemCount > 0 && (
            <span className="absolute -top-1 -right-1 bg-primary-orange text-white text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center">
              {cartItemCount}
            </span>
          )}
          <span className="sr-only">{t("accessibility.openCart")}</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side={locale === "he" ? "left" : "right"}
        className="w-[300px] sm:w-[400px]"
      >
        <SheetTitle className="sr-only">{t("accessibility.cartTitle")}</SheetTitle>
        <div className="flex flex-col h-full">
          <div className="flex-1 overflow-y-auto pt-12">
            {showDrawerSpinner ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-primary-orange" />
              </div>
            ) : cart && cart.items.length > 0 ? (
              <div className="space-y-3 px-4">
                {removeError && (
                  <p
                    className="text-center text-sm font-body text-red-600"
                    role="alert"
                  >
                    {removeError}
                  </p>
                )}
                {[...cart.items].reverse().map((item, reversedIndex) => {
                  // Count only paper books for display index (skip gift cards)
                  const reversedItems = [...cart.items].reverse();
                  const paperBooksBeforeThis = reversedItems
                    .slice(0, reversedIndex + 1)
                    .filter(
                      (i) =>
                        !i.isGiftCard &&
                        !i.isFramedArt &&
                        !i.isBambooBlanket &&
                        !i.isBirthPackage,
                    ).length;
                  const displayIndex = paperBooksBeforeThis;
                  const lineId = getLineId(item);
                  const isLineBusy = busyLineId === lineId;
                  return (
                    <div
                      key={item.id}
                      className="border border-gray-200 rounded-lg p-3 bg-white relative"
                      onClick={(e) => {
                        // Prevent clicks on the container from interfering
                        const target = e.target as HTMLElement;
                        if (
                          !target.closest('[role="button"]') &&
                          !target.closest("button")
                        ) {
                          // Only prevent if not clicking on action buttons
                          return;
                        }
                      }}
                    >
                      {isLineBusy && (
                        <div className="absolute inset-0 bg-white/80 rounded-lg flex items-center justify-center z-50">
                          <Loader2 className="w-6 h-6 animate-spin text-primary-orange" />
                        </div>
                      )}
                      {isCartOpen &&
                        !item.isFramedArt &&
                        !item.isBambooBlanket &&
                        getCartItemAvatarPreview(item).expectedCount > 0 && (
                          <CartItemGeneratedAvatars
                            item={item}
                            locale={locale}
                            size="compact"
                            className="mb-3 px-1"
                          />
                        )}

                      <div>
                        {(() => {
                          const pricing = getCartItemLinePricing(
                            item,
                            item.isGiftCard ||
                              item.isFramedArt ||
                              item.isBambooBlanket ||
                              item.isBirthPackage
                              ? undefined
                              : displayIndex,
                          );
                          const quantity =
                            item.quantity > 0 ? item.quantity : 1;
                          const bookColorDisplay = getBookColorDisplay(
                            item.bookColor,
                            t,
                          );
                          const blanketPattern = item.blanketPattern ?? "dots";
                          const bookTypeLabel = getBookTypeLabel(
                            item.bookFlow,
                            t,
                          );
                          const details = (
                            <CartLineItemDetails
                              locale={locale}
                              colorValue={
                                item.isBambooBlanket
                                  ? t(BLANKET_PATTERN_LABEL_KEYS[blanketPattern])
                                  : bookColorDisplay.label
                              }
                              colorSwatchSrc={
                                item.isBambooBlanket
                                  ? BLANKET_SWATCH_IMAGES[blanketPattern]
                                  : bookColorDisplay.swatch
                              }
                              showColorRow={
                                (!item.isGiftCard && !item.isFramedArt) ||
                                Boolean(item.isBambooBlanket)
                              }
                              styleValue={
                                item.isGiftCard || item.isBambooBlanket
                                  ? undefined
                                  : getStyleLabel(item.style, t)
                              }
                              showStyleRow={
                                !item.isGiftCard &&
                                !item.isBambooBlanket &&
                                item.style !== "pens" &&
                                Boolean(item.style)
                              }
                              typeValue={
                                item.isGiftCard ||
                                item.isFramedArt ||
                                item.isBambooBlanket
                                  ? undefined
                                  : item.isBirthPackage
                                    ? `${bookTypeLabel} · ${t(BLANKET_PATTERN_LABEL_KEYS[blanketPattern])}`
                                    : bookTypeLabel
                              }
                              showTypeRow={
                                !item.isGiftCard &&
                                !item.isFramedArt &&
                                !item.isBambooBlanket
                              }
                              quantity={quantity}
                              unitPrice={pricing.unitPrice}
                              lineTotal={pricing.lineTotal}
                              quantityControls={renderQuantityControls(item)}
                            />
                          );

                          if (item.isGiftCard) {
                            return (
                              <>
                                <CartLineItemHeader
                                  title={t("cart.giftCardTitle")}
                                  unitPrice={pricing.unitPrice}
                                  locale={locale}
                                />
                                {details}
                              </>
                            );
                          }

                          if (item.isBambooBlanket) {
                            return (
                              <div
                                className="flex items-start gap-2.5"
                                dir={locale === "he" ? "rtl" : "ltr"}
                              >
                                <div className="min-w-0 flex-1">
                                  <CartLineItemHeader
                                    title={t("cart.blanketTitle")}
                                    unitPrice={pricing.unitPrice}
                                    locale={locale}
                                  />
                                  {details}
                                </div>
                                {item.imageUrls?.[0] ? (
                                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-md bg-[#F3EEE8]">
                                    <Image
                                      src={item.imageUrls[0]}
                                      alt=""
                                      fill
                                      className="object-cover"
                                      sizes="64px"
                                    />
                                  </div>
                                ) : null}
                              </div>
                            );
                          }

                          if (item.isFramedArt) {
                            return (
                              <div
                                className="flex items-start gap-2.5"
                                dir={locale === "he" ? "rtl" : "ltr"}
                              >
                                <div className="min-w-0 flex-1">
                                  <CartLineItemHeader
                                    title={t("cart.framedArtTitle")}
                                    unitPrice={pricing.unitPrice}
                                    locale={locale}
                                  />
                                  {details}
                                </div>
                                {(item.framedImageUrl ?? item.imageUrls?.[0]) && (
                                  <div className="shrink-0 w-[3.8rem] md:self-start">
                                    <FramedArtFrameMockup
                                      imageUrl={
                                        item.framedImageUrl ?? item.imageUrls?.[0]
                                      }
                                      maxWidthClassName="w-full"
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          }

                          return (
                            <>
                              <CartLineItemHeader
                                title={
                                  item.isBirthPackage
                                    ? t("cart.birthPackageTitle").replace(
                                        "{pattern}",
                                        t(
                                          BLANKET_PATTERN_LABEL_KEYS[
                                            blanketPattern
                                          ],
                                        ),
                                      )
                                    : t("cart.book")
                                }
                                subtitle={
                                  item.isBirthPackage
                                    ? t("cart.birthPackageSubtitle")
                                    : undefined
                                }
                                unitPrice={pricing.unitPrice}
                                locale={locale}
                              />
                              {details}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-12 px-4">
                <ShoppingCart className="w-16 h-16 text-gray-300 mx-auto mb-4" />
                <p className="text-medium-gray font-body">{t("cart.empty")}</p>
                <Button
                  variant="contained"
                  color="primary"
                  onClick={() => router.push("/choose")}
                  className="cursor-pointer"
                  sx={{
                    mt: "16px",
                    textTransform: "none",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                    borderRadius: "10px",
                    py: 0.6,
                    px: 2,
                    minHeight: 34,
                    backgroundColor: "#693430",
                    "&:hover": {
                      backgroundColor: "#5a2b28",
                    },
                  }}
                >
                  {t("nav.createBook")}
                </Button>
              </div>
            )}
          </div>

          {/* Cart Footer */}
          {cart && cart.items.length > 0 && (
            <div className="border-t border-gray-200 px-4 py-4">
              <div className="flex justify-between items-center mb-4">
                <span className="text-lg font-body-bold text-dark-gray">
                  {t("cart.total")}
                </span>
                <span className="text-xl font-body-bold text-black">
                  {cart.totalAmount ? parseFloat(cart.totalAmount).toFixed(0) : "0"}{" "}
                  ₪
                </span>
              </div>
              <div className="mb-3">
                <TermsConsentCheckbox
                  id="acceptTermsDrawer"
                  checked={acceptedTerms}
                  onChange={handleAcceptedTermsChange}
                  showError={showTermsError}
                  disabled={isCheckingOut}
                />
              </div>
              <Button
                variant="contained"
                color="primary"
                onClick={() => void handleCheckout()}
                className="w-full cursor-pointer"
                disabled={isCheckoutBusy || isCheckingOut || !canCheckout}
                sx={{
                  textTransform: "none",
                  fontSize: "0.9rem",
                  fontWeight: 700,
                  borderRadius: "10px",
                  py: 0.8,
                  minHeight: 38,
                  mb: "8px",
                  cursor:
                    isCheckoutBusy || isCheckingOut || !canCheckout
                      ? "not-allowed"
                      : "pointer",
                }}
              >
                {isCheckoutBusy || isCheckingOut ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    {isCheckingOut ? t("cart.checkoutProgress") : t("cart.loading")}
                  </>
                ) : (
                  t("cart.checkout")
                )}
              </Button>
              <Button
                variant="outlined"
                color="primary"
                onClick={() => {
                  setCartOpen(false);
                  router.push("/cart");
                }}
                className="w-full cursor-pointer"
                sx={{
                  textTransform: "none",
                  fontSize: "0.85rem",
                  fontWeight: 600,
                  borderRadius: "10px",
                  py: 0.6,
                  minHeight: 34,
                  borderWidth: 1.5,
                }}
              >
                {t("cart.viewFull")}
              </Button>
              <button
                type="button"
                disabled={isResettingCart || busyLineId !== null}
                onClick={async () => {
                  setIsResettingCart(true);
                  setRemoveError(null);
                  try {
                    await resetCart();
                    setCartOpen(false);
                  } catch (error) {
                    console.error("Error resetting cart:", error);
                  } finally {
                    setIsResettingCart(false);
                  }
                }}
                className="mt-3 w-full text-center font-body text-sm text-medium-gray underline decoration-medium-gray/50 underline-offset-2 transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t("cart.clearAll")}
              </button>
            </div>
          )}
        </div>
      </SheetContent>

      {/* Confirmation Dialog */}
      <Dialog open={showConfirmDialog} onOpenChange={setShowConfirmDialog}>
        <DialogContent className="w-[calc(100%-2.5rem)] max-w-[425px]">
          <DialogHeader className="!text-center">
            <DialogTitle className="font-body-bold text-dark-gray mt-4">
              {t("cart.removeItem")}
            </DialogTitle>
            <DialogDescription className="font-body text-medium-gray">
              {t("cart.removeConfirm")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row-reverse gap-3 sm:gap-2 mt-4">
            <Button
              variant="contained"
              color="primary"
              onClick={handleConfirmRemove}
              className="cursor-pointer"
              sx={{
                textTransform: "none",
                fontWeight: 700,
              }}
            >
              {t("cart.remove")}
            </Button>
            <Button
              variant="outlined"
              color="primary"
              onClick={handleCancelRemove}
              className="cursor-pointer"
              sx={{
                textTransform: "none",
                fontWeight: 700,
              }}
            >
              {t("cart.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Sheet>
  );
}
