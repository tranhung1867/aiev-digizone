/**
 * Bật/tắt thông báo đẩy trên CHÍNH thiết bị đang mở. Phía server: push.ts.
 */
import { getPushStatus, getPushKey, pushSubscribe, pushUnsubscribe } from "@/lib/api";

/**
 * - insecure: đang mở bằng http qua WiFi - trình duyệt chỉ cho đẩy trên https/localhost
 * - install: iPhone chỉ cho đẩy khi mở từ icon trên màn hình chính
 * - blocked: người dùng đã từ chối trong cài đặt trình duyệt
 */
export type PushState = "on" | "off" | "insecure" | "install" | "blocked" | "unsupported";

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches;

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!window.isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return isIos() && !isStandalone() ? "install" : "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  const sub = await currentSubscription();
  // Trình duyệt còn đăng ký mà server đã quên (cài lại máy) thì vẫn là chưa bật
  return sub && (await getPushStatus(sub.endpoint)) ? "on" : "off";
}

/** Khóa server dạng base64url → byte. Safari không nhận chuỗi thô. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Phải gọi NGAY trong cú bấm: xin quyền sau một lần chờ mạng là iPhone từ chối */
export async function enablePush(lang: "vi" | "en"): Promise<PushState> {
  if ((await Notification.requestPermission()) !== "granted") {
    return Notification.permission === "denied" ? "blocked" : "off";
  }
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  const reg = await navigator.serviceWorker.ready;
  // Đăng ký cũ có thể gắn với khóa server khác - bỏ rồi làm lại cho chắc
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(await getPushKey()),
  });
  await pushSubscribe(sub.toJSON(), lang);
  return "on";
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await pushUnsubscribe(sub.endpoint);
  await sub.unsubscribe();
}

export async function pushEndpoint(): Promise<string | null> {
  return (await currentSubscription())?.endpoint ?? null;
}
