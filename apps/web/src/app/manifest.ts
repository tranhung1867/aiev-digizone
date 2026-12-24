import type { MetadataRoute } from "next";

/**
 * Cho phép cài dashboard lên màn hình chính điện thoại (Thêm vào MH chính).
 * Icon là file thật trong public/brand (sinh bởi scripts/build-brand.mjs) chứ
 * không phải data URI: hệ điều hành tự tải icon, không đọc được bundle.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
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
}
