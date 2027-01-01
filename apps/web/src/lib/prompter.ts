"use client";

/** Phần chung của hai màn chữ nhắc: /m/prompter (chỉ chữ) và /m/film (chữ + quay). */

import { useEffect, type RefObject } from "react";

export const COUNTDOWN = 3;

/** Đếm lùi mỗi giây một nấc, về 0 thì gọi onZero */
export function useCountdown(count: number, setCount: (n: number) => void, onZero: () => void) {
  useEffect(() => {
    if (count === 0) return;
    const timer = setTimeout(() => {
      setCount(count - 1);
      if (count === 1) onZero();
    }, 1000);
    return () => clearTimeout(timer);
    // Chỉ chạy lại khi nhảy số
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);
}

/** Cuộn đều: speed = 1 là chạy hết chữ trong đúng `seconds` giây */
export function usePrompterScroll(
  scroller: RefObject<HTMLDivElement | null>,
  { playing, seconds, speed, size, onEnd }: {
    playing: boolean;
    seconds: number;
    speed: number;
    size: number;
    onEnd: () => void;
  }
) {
  useEffect(() => {
    const el = scroller.current;
    if (!playing || !el) return;
    let raf = 0;
    let last = performance.now();
    // Giữ vị trí lẻ ở ngoài: trình duyệt làm tròn scrollTop, tốc độ chậm cộng
    // thẳng vào scrollTop là đứng yên mãi
    let pos = el.scrollTop;
    const step = (now: number) => {
      const distance = el.scrollHeight - el.clientHeight;
      pos += ((now - last) / 1000) * (distance / seconds) * speed;
      last = now;
      el.scrollTop = pos;
      if (pos >= distance) onEnd();
      else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, size, seconds]);
}

/**
 * Màn hình điện thoại tự tắt giữa chừng là hỏng cảnh quay. Không phải trình
 * duyệt nào cũng có (và cần https) - thiếu thì chữ vẫn chạy.
 */
export function useScreenOn(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let lock: WakeLockSentinel | null = null;
    let released = false;
    navigator.wakeLock
      ?.request("screen")
      .then((l) => {
        if (released) void l.release();
        else lock = l;
      })
      .catch(() => {});
    return () => {
      released = true;
      void lock?.release();
    };
  }, [on]);
}
