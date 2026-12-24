"use client";

import { Banner } from "@/components/Banner";
import type { Brief } from "@/lib/api";
import { briefWarnings } from "@/lib/briefCheck";
import { useT } from "@/lib/i18n";

/** Cảnh báo ghi chú trái với công tắc - tự ẩn khi không có gì trái nhau. */
export function BriefWarnings({
  brief,
  extraText,
}: {
  brief: Parameters<typeof briefWarnings>[0] | Brief;
  /** Chữ chưa nằm trong brief.notes (vd câu yêu cầu đang gõ ở Tạo video nhanh) */
  extraText?: string;
}) {
  const { t } = useT();
  const keys = briefWarnings(brief, extraText);
  if (keys.length === 0) return null;
  return (
    <Banner tone="danger" message={t("briefcheck.title")}>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-4">
        {keys.map((k) => (
          <li key={k} className="text-meta text-[var(--text-muted)]">
            {t(k)}
          </li>
        ))}
      </ul>
    </Banner>
  );
}
