"use client";

import type { SocialPlatform, SocialPostStatus, TiktokPrivacy } from "@/lib/api";
import { Badge, type BadgeTone } from "@/components/Badge";
import { useT } from "@/lib/i18n";

/** Tên thương hiệu - không dịch */
export const PLATFORM_LABEL: Record<SocialPlatform, string> = {
  tiktok: "TikTok",
  facebook: "Facebook",
  instagram: "Instagram",
  youtube: "YouTube",
};

const STATUS_TONE: Record<SocialPostStatus, BadgeTone> = {
  pending_review: "running",
  uploading: "running",
  scheduled: "muted",
  publishing: "running",
  published: "success",
  partial: "danger",
  failed: "danger",
  cancelled: "muted",
};

export function SocialStatusBadge({ status }: { status: SocialPostStatus }) {
  const { t } = useT();
  return <Badge tone={STATUS_TONE[status] ?? "muted"} label={t(`social.status.${status}`)} />;
}

/** Bài còn đang chuyển động - trang poll lại khi còn bài như vậy */
export function isInFlight(status: SocialPostStatus): boolean {
  return status === "uploading" || status === "publishing";
}

/** "2026-12-11T10:00:00Z" → giá trị cho <input type="datetime-local"> theo giờ máy */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Thứ Hai đầu tuần chứa ngày d, 00:00 giờ máy */
export function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // 0 = Thứ Hai
  x.setDate(x.getDate() - dow);
  return x;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Thứ tự hiển thị lựa chọn quyền xem TikTok - không có mặc định (luật UX của TikTok) */
export const TIKTOK_PRIVACY: TiktokPrivacy[] = [
  "PUBLIC_TO_EVERYONE",
  "FOLLOWER_OF_CREATOR",
  "MUTUAL_FOLLOW_FRIENDS",
  "SELF_ONLY",
];
