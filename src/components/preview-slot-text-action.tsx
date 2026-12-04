"use client";

import type { LucideIcon } from "lucide-react";
import { useLanguage } from "@/lib/LanguageContext";
import { cn } from "@/lib/utils";

type PreviewSlotTextActionProps = {
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  isLoading?: boolean;
  /** Spin the icon while loading (for refresh-style icons). */
  spinWhenLoading?: boolean;
  onClick: () => void;
  className?: string;
};

/** Small text + icon link under a preview image (Regenerate, Replace photo). */
export function PreviewSlotTextAction({
  label,
  icon: Icon,
  disabled = false,
  isLoading = false,
  spinWhenLoading = false,
  onClick,
  className,
}: PreviewSlotTextActionProps) {
  const { locale } = useLanguage();
  const isRtl = locale === "he";

  return (
    <div dir="ltr" className={cn("flex w-full justify-center", className)}>
      <button
        type="button"
        disabled={disabled || isLoading}
        onClick={onClick}
        className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 font-body text-xs leading-relaxed text-medium-gray transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span dir={isRtl ? "rtl" : "ltr"}>{label}</span>
        <Icon
          className={cn(
            "h-3.5 w-3.5 shrink-0",
            spinWhenLoading && isLoading && "animate-spin",
          )}
          strokeWidth={2}
          aria-hidden
        />
      </button>
    </div>
  );
}
