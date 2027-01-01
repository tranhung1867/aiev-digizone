"use client";

/**
 * Khi nào dùng giao diện điện thoại (components/phone) thay cho dashboard.
 *
 * Màn hẹp + trang có bản điện thoại + người dùng không chọn "bản đầy đủ". Trang
 * không có bản điện thoại (Cấu hình, Tự động cắt, trình chỉnh sửa…) vẫn mở bằng
 * dashboard co hẹp như trước.
 */

import { useSyncExternalStore } from "react";

/** Khớp ngưỡng điện thoại trong globals.css */
const PHONE_QUERY = "(max-width: 767.98px)";
/** sessionStorage: đóng ứng dụng mở lại là về giao diện gọn */
const FULL_KEY = "aiev-full-ui";
const CHANGED = "aiev-full-ui-changed";

const PHONE_PATHS = /^\/(?:|new|ideas(?:\/[^/]+)?|social|channels|projects(?:\/[^/]+(?:\/post)?)?)\/?$/;

/**
 * Chạy trước khi vẽ: HTML dựng sẵn là bản máy tính, không giấu đi thì điện thoại
 * nháy dashboard một nhịp trước khi React đổi sang bản điện thoại.
 */
export const PHONE_SCRIPT = `try{if(matchMedia("${PHONE_QUERY}").matches&&sessionStorage.getItem("${FULL_KEY}")!=="1"&&${PHONE_PATHS}.test(location.pathname))document.documentElement.setAttribute("data-phone","")}catch(e){}`;

function isFull(): boolean {
  try {
    return sessionStorage.getItem(FULL_KEY) === "1";
  } catch {
    return false;
  }
}

export function setFullUi(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(FULL_KEY, "1");
    else sessionStorage.removeItem(FULL_KEY);
  } catch {
    // Bị chặn lưu trữ - giữ nguyên giao diện đang dùng
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener("change", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    mq.removeEventListener("change", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

const narrow = () => window.matchMedia(PHONE_QUERY).matches;
const no = () => false;

export const isPhonePath = (pathname: string) => PHONE_PATHS.test(pathname);

/** Đọc thẳng trình duyệt - chỉ gọi trong effect / trình xử lý sự kiện */
export const isPhoneUi = (pathname: string) => narrow() && !isFull() && isPhonePath(pathname);

export function usePhoneUi(pathname: string): boolean {
  return useSyncExternalStore(subscribe, () => isPhoneUi(pathname), no);
}
