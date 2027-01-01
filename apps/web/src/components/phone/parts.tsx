"use client";

/** Mảnh ghép của giao diện điện thoại - class nằm ở phone.css. */

import { Check, ChevronRight, Film, Loader2, X, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Modal } from "@/components/Modal";
import { usePhone } from "@/components/phone/context";
import { mediaUrl } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { setFullUi } from "@/lib/phoneUi";

export function BigButton({
  tone,
  busy = false,
  children,
  disabled,
  ...rest
}: ComponentProps<"button"> & { tone?: "primary" | "strong"; busy?: boolean }) {
  return (
    <button type="button" className="ph-btn" data-tone={tone} disabled={disabled || busy} {...rest}>
      {busy && <Loader2 size={18} strokeWidth={2.25} className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

/** Đầu màn con: nút quay lại (hoặc đóng) + tên màn */
export function TopBar({
  title,
  back,
  close = false,
  right,
}: {
  title: string;
  back: string;
  close?: boolean;
  right?: ReactNode;
}) {
  const { t } = useT();
  const Icon = close ? X : ArrowLeft;
  return (
    <header className="ph-top">
      <Link href={back} className="ph-round" aria-label={close ? t("common.close") : t("ph.back")}>
        <Icon size={22} strokeWidth={2} aria-hidden="true" />
      </Link>
      <h1>{title}</h1>
      {right}
    </header>
  );
}

export function Row({
  label,
  hint,
  value,
  onClick,
  disabled,
}: {
  label: ReactNode;
  hint?: ReactNode;
  value?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="ph-row" onClick={onClick} disabled={disabled}>
      <span className="ph-row-main">
        <span>{label}</span>
        {hint && <span className="ph-meta ph-clamp">{hint}</span>}
      </span>
      {value !== undefined && <span className="ph-row-value">{value}</span>}
      <ChevronRight
        size={18}
        strokeWidth={2}
        className="shrink-0 text-[var(--text-muted)]"
        aria-hidden="true"
      />
    </button>
  );
}

export function RadioRow({
  label,
  hint,
  value,
  checked,
  onClick,
  disabled,
}: {
  label: ReactNode;
  hint?: ReactNode;
  value?: ReactNode;
  checked: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      className="ph-row"
      onClick={onClick}
      disabled={disabled}
    >
      <span className="ph-radio" aria-hidden="true" />
      <span className="ph-row-main">
        <span>{label}</span>
        {hint && <span className="ph-meta ph-clamp">{hint}</span>}
      </span>
      {value !== undefined && <span className="ph-meta shrink-0">{value}</span>}
    </button>
  );
}

export function Chip({
  pressed,
  children,
  ...rest
}: ComponentProps<"button"> & { pressed?: boolean }) {
  return (
    <button type="button" className="ph-chip" aria-pressed={pressed} {...rest}>
      {pressed && <Check size={16} strokeWidth={2.5} className="shrink-0" aria-hidden="true" />}
      <span className="truncate">{children}</span>
    </button>
  );
}

export function Sheet(props: {
  title: ReactNode;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  dismissible?: boolean;
}) {
  return <Modal sheet {...props} />;
}

/** Lỗi nói bằng lời thường; nguyên văn từ server nằm ngay dưới, không giấu */
export function Problem({ title, detail }: { title: string; detail?: string | null }) {
  // Lỗi của nút ở đáy hiện trên đầu màn đang cuộn - không kéo tới thì bấm như không
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Phải có ngoặc nhọn: Chrome mới trả Promise ở đây, trả nó ra là React gọi nhầm
    // thành hàm dọn dẹp và sập cả màn lúc câu lỗi biến mất
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [detail]);
  return (
    <div ref={ref} className="ph-note" data-tone="danger" role="alert">
      <p className="font-semibold">{title}</p>
      {detail && <p className="ph-meta break-words">{detail}</p>}
    </div>
  );
}

/** Khung hình đầu của video - không có video thì hình thế chỗ */
export function Thumb({
  src,
  version,
  width,
  height,
}: {
  src: string | null;
  version?: string | null;
  width?: number;
  height?: number;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="ph-thumb" style={{ width, height }} aria-hidden="true">
      {src && !broken ? (
        <video
          // #t: iPhone không vẽ khung nào nếu chưa tua
          src={`${videoUrl(src, version)}#t=0.5`}
          muted
          playsInline
          preload="metadata"
          tabIndex={-1}
          onError={() => setBroken(true)}
        />
      ) : (
        <Film size={22} strokeWidth={1.5} />
      )}
    </span>
  );
}

/** Bản nháp ghi đè cùng tên file nên phải kèm mốc thời gian */
export function videoUrl(rel: string, version?: string | null): string {
  const url = mediaUrl(rel);
  if (!version) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${encodeURIComponent(version)}`;
}

/** Sang giao diện như trên máy tính, ở trang `to` (bỏ trống = trang đang mở) */
export function useOpenFull(): (to?: string) => void {
  const router = useRouter();
  return (to) => {
    setFullUi(true);
    if (to) router.push(to);
  };
}

export function FullVersionLink({ to, label }: { to?: string; label?: string }) {
  const { t } = useT();
  const open = useOpenFull();
  return (
    <button type="button" className="ph-link" data-tone="muted" onClick={() => open(to)}>
      {label ?? t("ph.full.open")}
    </button>
  );
}

export function ChannelSheet({
  open,
  onClose,
  onPicked,
}: {
  open: boolean;
  onClose: () => void;
  onPicked?: (id: string) => void;
}) {
  const { t } = useT();
  const { channels, channel, pickChannel } = usePhone();
  return (
    <Sheet title={t("ph.channel.pick")} open={open} onClose={onClose}>
      <div role="radiogroup" aria-label={t("ph.channel.pick")}>
        {channels?.map((c) => (
          <RadioRow
            key={c.id}
            label={c.name}
            hint={c.description || undefined}
            checked={c.id === channel?.id}
            onClick={() => {
              pickChannel(c.id);
              onPicked?.(c.id);
              onClose();
            }}
          />
        ))}
      </div>
    </Sheet>
  );
}
