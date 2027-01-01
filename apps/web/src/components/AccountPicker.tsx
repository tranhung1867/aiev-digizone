"use client";

import { useEffect, useState } from "react";
import { getSocialAccounts, type SocialAccount } from "@/lib/api";
import { PLATFORM_LABEL } from "@/app/social/shared";
import { FilterChip } from "@/components/Toolbar";
import { useT } from "@/lib/i18n";

/** Chọn nhiều tài khoản mạng xã hội đã nối qua Zernio. */
export function AccountPicker({
  value,
  onChange,
  onAccounts,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  /** Báo danh sách đã tải về - nơi dùng cần biết nền tảng của từng tài khoản */
  onAccounts?: (accounts: SocialAccount[]) => void;
}) {
  const { t } = useT();
  const [accounts, setAccounts] = useState<SocialAccount[] | null>(null);

  useEffect(() => {
    getSocialAccounts()
      .then((r) => {
        setAccounts(r.accounts);
        onAccounts?.(r.accounts);
      })
      // Chưa nối Zernio thì coi như chưa có tài khoản - ô này là tùy chọn
      .catch(() => setAccounts([]));
    // Chỉ tải một lần lúc mở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (accounts === null) return null;
  // Tài khoản đã gỡ khỏi Zernio vẫn phải hiện, không thì không bỏ chọn được
  const missing = value.filter((id) => !accounts.some((a) => a.id === id));
  if (accounts.length === 0 && missing.length === 0) {
    return (
      <p className="text-sm text-[var(--text-muted)]">{t("social.accounts.empty")}</p>
    );
  }
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="flex flex-wrap gap-2">
      {accounts.map((a) => (
        <FilterChip key={a.id} active={value.includes(a.id)} onClick={() => toggle(a.id)}>
          {PLATFORM_LABEL[a.platform]} ·{" "}
          {a.username ? `@${a.username}` : a.displayName}
        </FilterChip>
      ))}
      {missing.map((id) => (
        <FilterChip key={id} active onClick={() => toggle(id)}>
          {t("channels.account-missing")}
        </FilterChip>
      ))}
    </div>
  );
}
