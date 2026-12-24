import type { MetadataRoute } from "next";

/**
 * Cho phép cài dashboard lên màn hình chính điện thoại (Thêm vào MH chính).
 * Icon là file thật trong public/brand (sinh bởi scripts/build-brand.mjs) chứ
 * không phải data URI: hệ điều hành tự tải icon, không đọc được bundle.
 *
 * Là route riêng thay vì file quy ước app/manifest.ts của Next: Next tự chèn thẻ
 * link KHÔNG kèm cookie, mà đứng sau Cloudflare Access thì file này bị chặn và
 * Android không cho cài. Thẻ link có crossOrigin nằm ở app/layout.tsx.
 */
const MANIFEST: MetadataRoute.Manifest = {
  id: "/",
  name: "AI Edit Video by: Digizone Việt Nam",
  short_name: "AIEV",
  description: "Edit video tự động bằng AI",
  lang: "vi",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "white",
  theme_color: "white",
  icons: [
    { src: "/brand/app-192.png", sizes: "192x192", type: "image/png" },
    { src: "/brand/app-512.png", sizes: "512x512", type: "image/png" },
    { src: "/brand/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

export const dynamic = "force-static";

export function GET(): Response {
  return new Response(JSON.stringify(MANIFEST), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
