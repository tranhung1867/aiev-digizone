"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isPhoneUi } from "@/lib/phoneUi";

/** Địa chỉ chỉ có bản điện thoại: mở trên máy tính thì đưa về trang tương ứng */
export function DesktopRedirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    if (!isPhoneUi(window.location.pathname)) router.replace(to + window.location.search);
  }, [router, to]);
  return null;
}
