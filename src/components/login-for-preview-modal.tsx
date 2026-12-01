"use client";

import Button from "@mui/material/Button";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLanguage } from "@/lib/LanguageContext";

type LoginForPreviewModalProps = {
  open: boolean;
  /** Shown above the buttons, e.g. after a cancelled or failed login. */
  notice?: string;
  isRedirecting: boolean;
  onLogin: () => void;
  onOrderWithoutPreview: () => void;
  onDismiss: () => void;
};

/**
 * Upload page: "log in to see a preview, or order without one".
 * Shown when the login-for-preview flag is on and the customer is logged out.
 */
export function LoginForPreviewModal({
  open,
  notice,
  isRedirecting,
  onLogin,
  onOrderWithoutPreview,
  onDismiss,
}: LoginForPreviewModalProps) {
  const { t, locale } = useLanguage();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !isRedirecting) onDismiss();
      }}
    >
      <DialogContent
        dir={locale === "he" ? "rtl" : "ltr"}
        className="w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white px-5 pb-6 pt-8 sm:px-6"
      >
        <DialogTitle className="text-center font-heading text-xl leading-snug text-dark-gray">
          {t("loginForPreview.title")}
        </DialogTitle>
        <DialogDescription className="text-center font-body text-base leading-relaxed text-dark-gray">
          {t("loginForPreview.body")}
        </DialogDescription>
        <p className="-mt-2 text-center font-body text-sm text-medium-gray">
          {t("loginForPreview.photosKept")}
        </p>

        {notice && (
          <div className="rounded-lg border border-gray-200 bg-warm-cream p-3 text-center font-body text-sm text-dark-gray">
            {notice}
          </div>
        )}

        <div className="mt-2 flex flex-col gap-3">
          <Button
            variant="contained"
            color="primary"
            onClick={onLogin}
            disabled={isRedirecting}
            className="w-full cursor-pointer"
            sx={{
              borderRadius: "12px",
              textTransform: "none",
              fontSize: "1rem",
              fontWeight: 700,
              py: 1.5,
              boxShadow: "none",
            }}
          >
            {isRedirecting ? (
              <span className="flex items-center gap-2">
                <Loader2 className="h-5 w-5 animate-spin" />
                {t("loginForPreview.redirecting")}
              </span>
            ) : (
              t("loginForPreview.loginButton")
            )}
          </Button>
          <Button
            variant="text"
            color="primary"
            onClick={onOrderWithoutPreview}
            disabled={isRedirecting}
            className="w-full cursor-pointer"
            sx={{
              color: "primary.dark",
              borderRadius: "12px",
              textTransform: "none",
              fontSize: "0.95rem",
              py: 1,
            }}
          >
            {t("loginForPreview.withoutPreviewButton")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
