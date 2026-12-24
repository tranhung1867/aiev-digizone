"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { NotifyControl } from "@/components/NotifyControl";
import { useT } from "@/lib/i18n";
import { X } from "lucide-react";

/**
 * Hiện một lần ngay sau khi gửi clip từ "Tạo video nhanh" (?sent=1): nói rõ là
 * cất máy được rồi. Không nói thì người dùng cứ giữ trang mở chờ.
 */
export function SentNotice() {
  const { t } = useT();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("sent")) return;
    setShow(true);
    // Gỡ khỏi địa chỉ để tải lại trang không hiện lại lần nữa
    url.searchParams.delete("sent");
    window.history.replaceState(window.history.state, "", url);
  }, []);

  if (!show) return null;
  return (
    <Card
      title={t("sent.title")}
      actions={
        <IconButton label={t("common.close")} size="sm" onClick={() => setShow(false)}>
          <X size={14} strokeWidth={2} />
        </IconButton>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm">{t("sent.body")}</p>
        <NotifyControl />
      </div>
    </Card>
  );
}
