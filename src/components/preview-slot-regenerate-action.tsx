"use client";

import { ImagePlus, RefreshCw } from "lucide-react";
import { PreviewSlotTextAction } from "@/components/preview-slot-text-action";
import { useLanguage } from "@/lib/LanguageContext";

type PreviewSlotActionProps = {
  disabled?: boolean;
  isLoading?: boolean;
  onClick: () => void;
  className?: string;
};

export function PreviewSlotRegenerateAction(props: PreviewSlotActionProps) {
  const { t } = useLanguage();
  return (
    <PreviewSlotTextAction
      {...props}
      label={t("preview.regenerateShort")}
      icon={RefreshCw}
      spinWhenLoading
    />
  );
}

export function PreviewSlotReplaceAction(props: PreviewSlotActionProps) {
  const { t } = useLanguage();
  return (
    <PreviewSlotTextAction
      {...props}
      label={t("preview.replaceImageShort")}
      icon={ImagePlus}
    />
  );
}
