import { addDays, sameDay } from "@/app/social/shared";
import type { SocialPost } from "@/lib/api";

/** Giờ gợi ý: buổi tối, lúc người Việt lướt điện thoại nhiều. Chỉ là gợi ý, đổi được. */
const SLOT_HOUR = 19;
const SLOT_DAYS = 14;
/** Server đòi cách hiện tại ít nhất 5 phút; bản hoàn chỉnh còn phải xuất xong trước giờ đăng */
const LEAD_MS = 45 * 60_000;

/** Bài đã hoặc sắp lên - bài hỏng, đã hủy, chờ duyệt không giữ chỗ */
export const holdsSlot = (p: SocialPost) =>
  !["failed", "cancelled", "pending_review"].includes(p.status);

export const postTime = (p: SocialPost) => new Date(p.scheduledFor ?? p.createdAt);

/** Tối gần nhất chưa có bài nào */
export function nextFreeSlot(posts: SocialPost[], now = new Date()): Date {
  const taken = posts.filter(holdsSlot).map(postTime);
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate(), SLOT_HOUR);
  for (let i = 0; i < SLOT_DAYS; i++) {
    const slot = addDays(first, i);
    if (slot.getTime() < now.getTime() + LEAD_MS) continue;
    if (!taken.some((d) => sameDay(d, slot))) return slot;
  }
  return addDays(first, SLOT_DAYS);
}

/** "19:00, Thứ Bảy 2/1" */
export function whenText(d: Date, lang: "vi" | "en"): string {
  const locale = lang === "en" ? "en-GB" : "vi-VN";
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const day = d.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "numeric" });
  return `${time}, ${day}`;
}
