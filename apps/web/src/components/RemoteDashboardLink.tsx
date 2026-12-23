"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { getDashboardToken } from "@/lib/api";
import { CopyButton } from "@/components/CopyButton";
import { useT } from "@/lib/i18n";

/**
 * Link + QR mở DASHBOARD qua Cloudflare Tunnel trên điện thoại.
 * Điện thoại không tự lấy được token truy cập (chỉ trình duyệt trên chính máy
 * chủ lấy được), nên link phải mang `?t=<token>`; trang tự cất token rồi gỡ khỏi
 * thanh địa chỉ. Link này = quyền vào toàn bộ dashboard: không gửi cho người khác.
 */
export function RemoteDashboardLink({
  baseUrl,
  path = "/",
}: {
  baseUrl: string;
  /** Trang mở ra trên điện thoại - mặc định là Dashboard */
  path?: string;
}) {
  const { t } = useT();
  const [link, setLink] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getDashboardToken()
      .then((token) => {
        if (!alive || !token) return;
        setLink(`${baseUrl.replace(/\/+$/, "")}${path}?t=${encodeURIComponent(token)}`);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [baseUrl, path]);

  useEffect(() => {
    if (!link) return;
    let alive = true;
    QRCode.toDataURL(link, { width: 480, margin: 1, errorCorrectionLevel: "M" })
      .then((d) => alive && setQr(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [link]);

  if (!link) return null;
  return (
    <div className="mt-3 flex flex-col gap-2">
      <p className="label">{t("tunnel.phone-title")}</p>
      <div className="flex flex-wrap items-start gap-4">
        {qr && (
          /* Nền trắng là yêu cầu chức năng: camera cần tương phản đen/trắng */
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qr}
            alt={t("tunnel.phone-qr-alt")}
            className="h-44 w-44 rounded-[var(--radius)] border border-[var(--border)] bg-white p-2"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-meta text-[var(--text-muted)]">{t("tunnel.phone-desc")}</p>
          <div>
            <CopyButton value={link} label={t("tunnel.phone-copy")} />
          </div>
          <p className="text-meta text-[var(--danger)]">{t("tunnel.phone-warn")}</p>
        </div>
      </div>
    </div>
  );
}
