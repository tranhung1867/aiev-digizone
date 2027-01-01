"use client";

import { useEffect } from "react";
import type { SocialAccount, SocialPlan, TiktokPrivacy } from "@/lib/api";
import { useTiktokPrivacyOptions } from "@/app/social/shared";
import { Field } from "@/components/Field";
import { Segmented } from "@/components/Segmented";
import { useT } from "@/lib/i18n";

export type SocialPostOptionsValue = Pick<SocialPlan, "youtubeVisibility" | "tiktok">;

/** Quyền riêng tư đặt sẵn theo nền tảng đã chọn - dùng ở trang dự án và hồ sơ kênh. */
export function SocialPostOptions({
  id,
  accounts,
  value,
  onChange,
}: {
  id: string;
  /** Chỉ các tài khoản ĐÃ CHỌN */
  accounts: SocialAccount[];
  value: SocialPostOptionsValue;
  onChange: (patch: Partial<SocialPostOptionsValue>) => void;
}) {
  const { t } = useT();
  const tiktokIds = accounts.filter((a) => a.platform === "tiktok").map((a) => a.id);
  const { options, onlyPublic } = useTiktokPrivacyOptions(tiktokIds);
  const { tiktok } = value;

  // Lựa chọn cũ không còn hợp lệ với tài khoản này (vd Business) → bỏ chọn để người dùng chọn lại
  useEffect(() => {
    if (tiktok.privacyLevel && !options.includes(tiktok.privacyLevel as TiktokPrivacy)) {
      onChange({ tiktok: { ...tiktok, privacyLevel: "" } });
    }
    // onChange là hàm mới mỗi lượt render của cha - chỉ chạy lại khi dữ liệu đổi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, tiktok.privacyLevel]);

  return (
    <>
      {tiktokIds.length > 0 && (
        <Field label={t("social.tiktok.privacy")} htmlFor={`tt-${id}`} hint={t("social.plan.tiktok-hint")}>
          <select
            id={`tt-${id}`}
            className="input"
            value={tiktok.privacyLevel}
            onChange={(e) => onChange({ tiktok: { ...tiktok, privacyLevel: e.target.value } })}
          >
            <option value="">{t("social.tiktok.privacy-pick")}</option>
            {options.map((p) => (
              <option key={p} value={p}>
                {t(`social.tiktok.privacy.${p}`)}
              </option>
            ))}
          </select>
          {onlyPublic && <p className="text-meta text-[var(--text-muted)]">{t("social.tiktok.only-public")}</p>}
        </Field>
      )}
      {accounts.some((a) => a.platform === "youtube") && (
        <Field label={t("social.compose.yt-visibility")}>
          <Segmented
            label={t("social.compose.yt-visibility")}
            value={value.youtubeVisibility}
            onChange={(v) => onChange({ youtubeVisibility: v })}
            options={(["public", "unlisted", "private"] as const).map((v) => ({ value: v, label: t(`social.yt.${v}`) }))}
          />
        </Field>
      )}
    </>
  );
}
