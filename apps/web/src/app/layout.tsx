import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./globals.css";
import { APPLE_ICON, FAVICON } from "@/lib/brand";
import { Shell } from "@/components/Shell";
import { StaleChunkGuard } from "@/components/StaleChunkGuard";
import { LanguageProvider } from "@/lib/i18n";
import { EventsProvider } from "@/lib/useEvents";

export const metadata: Metadata = {
  title: "AI Edit Video by: Digizone Việt Nam",
  description: "Edit video tự động bằng AI",
  // Data URI biên dịch vào bundle chứ không trỏ tới /brand/favicon.png: chép đè
  // file trong public/ không đổi được favicon của ứng dụng nữa. Xem
  // scripts/build-brand.mjs.
  // Icon iPhone cũng phải là data URI: iPhone tải icon không kèm cookie nên
  // Cloudflare Access trả về trang đăng nhập, màn hình chính không có logo.
  icons: { icon: FAVICON, apple: { url: APPLE_ICON, sizes: "180x180", type: "image/png" } },
  // Mở từ icon trên màn hình chính iPhone thì chạy toàn màn hình như ứng dụng
  appleWebApp: { capable: true, title: "AIEV", statusBarStyle: "default" },
};

// viewport-fit=cover: thanh menu đáy tự chừa vạch vuốt của iPhone bằng
// env(safe-area-inset-bottom) - không có dòng này thì giá trị đó luôn bằng 0
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/** Chống FOUC: áp data-theme trước khi paint. Mặc định light. */
const THEME_SCRIPT = `try{if(localStorage.getItem("theme")==="dark")document.documentElement.setAttribute("data-theme","dark")}catch(e){}`;

/**
 * Link tunnel `?t=<token>`: cất token vào localStorage (khóa TOKEN_KEY của
 * lib/api.ts) rồi gỡ khỏi thanh địa chỉ NGAY trước khi paint - đợi tới lúc
 * ensureToken() chạy thì URL có token đã nằm trên màn hình và trong lịch sử.
 * Ghi localStorage hỏng thì để nguyên ?t= cho ensureToken() tự xử lý.
 */
const TOKEN_URL_SCRIPT = `try{var u=new URL(location.href),t=u.searchParams.get("t");if(t&&!u.searchParams.get("k")){localStorage.setItem("aiev_api_token",t);u.searchParams.delete("t");history.replaceState(history.state,"",u.pathname+u.search+u.hash)}}catch(e){}`;

/** Sự kiện mời cài ứng dụng của Chromium hay tới trước khi React chạy - cất lại cho InstallAppButton */
const INSTALL_SCRIPT = `addEventListener("beforeinstallprompt",function(e){window.__aievInstall=e});`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        {/* use-credentials: gửi kèm cookie để Cloudflare Access cho qua */}
        <link rel="manifest" href="/app.webmanifest" crossOrigin="use-credentials" />
      </head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: TOKEN_URL_SCRIPT + THEME_SCRIPT + INSTALL_SCRIPT }} />
        <StaleChunkGuard />
        <LanguageProvider>
          <EventsProvider>
            <Shell>{children}</Shell>
          </EventsProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
