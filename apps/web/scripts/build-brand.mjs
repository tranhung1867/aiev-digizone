#!/usr/bin/env node
/**
 * Nướng logo + favicon của noti.vn thẳng vào mã nguồn dưới dạng data URI.
 *
 * Đọc  : apps/web/public/brand/*.png   (ảnh gốc, độ phân giải cao - nguồn sự thật)
 * Ghi  : apps/web/src/lib/brand.ts     (hằng số base64, file SINH RA - đừng sửa tay)
 * Chạy : node scripts/build-brand.mjs  (chỉ khi thay logo, KHÔNG nằm trong build)
 *
 * VÌ SAO NƯỚNG VÀO CODE:
 * Nhận diện của chính ứng dụng phải luôn là nhận diện noti.vn. Để ở dạng file
 * tĩnh trong public/ thì chỉ cần chép đè ba cái PNG là đổi được logo cả app.
 * Thành hằng số biên dịch vào bundle thì thay ảnh trong public/ không còn tác
 * dụng gì nữa - muốn đổi phải sửa nguồn rồi chạy lại script này.
 *
 * Lưu ý: logo mà NGƯỜI DÙNG tải lên trong Style Design là chuyện hoàn toàn
 * khác. Cái đó nằm ở assets/styles/files/, đi qua đường /media/ của backend, và
 * chỉ dùng để đóng dấu lên VIDEO. Hai đường không hề đụng nhau - kiểm lại bằng
 * cách grep "/brand/" trong apps/server: không có kết quả nào.
 *
 * VÌ SAO PHẢI THU NHỎ TRƯỚC KHI MÃ HÓA:
 * Ảnh gốc là 3577x1056 (logo) và 1000x1000 (favicon), trong khi chỗ hiển thị
 * chỉ cao 28px và 16-32px - to gấp mấy chục lần mức cần. Nướng nguyên cỡ đó
 * thành base64 là nhét 280KB chuỗi vào bundle, đổi một vấn đề lấy một vấn đề
 * tệ hơn. Thu về đúng cỡ (gấp 3 lần cỡ hiển thị cho màn hình nét cao) thì tổng
 * còn khoảng 21KB - NHẸ HƠN cả cách tải ba file rời như trước.
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "..");
const SRC = join(WEB, "public", "brand");
const OUT = join(WEB, "src", "lib", "brand.ts");

/**
 * Chiều cao đích = 3x chiều cao hiển thị thật.
 * - Logo hiện ở `h-7` (28px) trên topbar → 84px.
 * - Favicon: 64px phủ đủ mọi cỡ trình duyệt dùng (16/32/48).
 * Đổi chỗ hiển thị thì sửa luôn số ở đây rồi chạy lại script.
 */
const JOBS = [
  { file: "logo-duong-ban.png", name: "LOGO_LIGHT", height: 84 },
  { file: "logo-am-ban.png", name: "LOGO_DARK", height: 84 },
  { file: "favicon.png", name: "FAVICON", height: 64 },
];

/**
 * Icon ứng dụng khi cài lên màn hình chính điện thoại. Hệ điều hành tự tải các
 * file này nên phải là file thật, và phải có nền đặc: iPhone tô ĐEN chỗ trong
 * suốt. `scale` = phần logo chiếm trong khung; bản maskable bị Android cắt tròn
 * nên phải chừa lề rộng hơn.
 *
 * Riêng icon iPhone còn được nướng vào brand.ts (APPLE_ICON): iPhone tải icon
 * KHÔNG kèm cookie, đứng sau Cloudflare Access là nhận trang đăng nhập thay vì
 * ảnh rồi tự vẽ một ô chữ cái. Ảnh nằm sẵn trong trang thì không phải tải gì.
 */
const APP_ICONS = [
  { out: "app-192.png", size: 192, scale: 0.84 },
  { out: "app-512.png", size: 512, scale: 0.84 },
  { out: "app-maskable-512.png", size: 512, scale: 0.6 },
  { out: "app-apple-180.png", size: 180, scale: 0.8 },
];
for (const icon of APP_ICONS) {
  const inner = Math.round(icon.size * icon.scale);
  const pad = Math.floor((icon.size - inner) / 2);
  const mark = await sharp(join(SRC, "favicon.png")).resize(inner, inner).toBuffer();
  await sharp({
    create: { width: icon.size, height: icon.size, channels: 3, background: "white" },
  })
    .composite([{ input: mark, left: pad, top: pad }])
    .png({ compressionLevel: 9, palette: true })
    .toFile(join(SRC, icon.out));
}

const parts = [];
let total = 0;

for (const job of JOBS) {
  const original = await readFile(join(SRC, job.file));
  const resized = await sharp(original)
    .resize({ height: job.height, withoutEnlargement: true })
    .png({ compressionLevel: 9, palette: true })
    .toBuffer();

  const { width, height } = await sharp(resized).metadata();
  const b64 = resized.toString("base64");
  total += b64.length;

  parts.push({ ...job, width, height, b64, bytes: resized.length });
  console.log(
    `${job.file.padEnd(20)} -> ${width}x${height}  ` +
      `${(original.length / 1024).toFixed(1)}KB -> ${(resized.length / 1024).toFixed(1)}KB`
  );
}

const appleIcon = await readFile(join(SRC, "app-apple-180.png"));
parts.push({
  file: "app-apple-180.png",
  name: "APPLE_ICON",
  width: 180,
  height: 180,
  b64: appleIcon.toString("base64"),
  bytes: appleIcon.length,
});
total += parts.at(-1).b64.length;

const body = `// FILE NÀY DO MÁY SINH RA - ĐỪNG SỬA TAY.
// Nguồn: apps/web/public/brand/*.png
// Tạo lại: cd apps/web && node scripts/build-brand.mjs
//
// Logo và favicon của chính ứng dụng, nướng thẳng vào bundle dưới dạng data URI
// để nhận diện noti.vn không đổi được bằng cách chép đè file trong public/.
// Logo người dùng tải lên ở Style Design là đường hoàn toàn khác (assets/styles,
// phục vụ qua /media, chỉ dùng đóng dấu lên video) - xem scripts/build-brand.mjs.

${parts
  .map(
    (p) =>
      `/** ${p.file} - ${p.width}x${p.height}, ${(p.bytes / 1024).toFixed(1)}KB */\n` +
      `export const ${p.name} =\n  "data:image/png;base64,${p.b64}";`
  )
  .join("\n\n")}
`;

await writeFile(OUT, body, "utf8");
console.log(
  `\nĐã ghi ${OUT}\ntổng base64: ${(total / 1024).toFixed(1)}KB`
);
