"use client";

import Checkbox from "@mui/material/Checkbox";
import { useLanguage } from "@/lib/LanguageContext";

type TermsConsentCheckboxProps = {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  showError: boolean;
  disabled?: boolean;
};

/**
 * "I have read and agree to the Terms of Service" checkbox shown above the
 * checkout button (cart page and cart drawer). Checkout is blocked until it is
 * checked; the parent decides when to show the error.
 */
export function TermsConsentCheckbox({
  id,
  checked,
  onChange,
  showError,
  disabled = false,
}: TermsConsentCheckboxProps) {
  const { t, locale } = useLanguage();
  const isHe = locale === "he";
  const errorId = `${id}-error`;

  return (
    <div dir={isHe ? "rtl" : "ltr"}>
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          size="small"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          disabled={disabled}
          inputProps={{
            "aria-invalid": showError,
            "aria-describedby": showError ? errorId : undefined,
          }}
          sx={{
            padding: 0,
            marginTop: "1px",
            color: "#693430",
            "&.Mui-checked": { color: "#693430" },
            "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.04)" },
          }}
        />
        <label
          htmlFor={id}
          className="text-sm text-dark-gray font-body cursor-pointer"
        >
          {t("cart.termsConsent.prefix")}
          <a
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="underline cursor-pointer hover:text-accent-burgundy"
          >
            {t("cart.termsConsent.link")}
          </a>
        </label>
      </div>
      {showError && (
        <p
          id={errorId}
          role="alert"
          className="mt-1.5 text-sm font-body text-red-600"
        >
          {t("cart.termsConsent.error")}
        </p>
      )}
    </div>
  );
}
