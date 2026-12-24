/*
 * Service worker CHỈ để nhận thông báo đẩy (gửi clip xong cất máy, video xong
 * thì báo). Cố ý không có sự kiện "fetch", không lưu đệm trang nào: dashboard
 * phải luôn lấy bản mới từ máy chủ, đệm lại là sau mỗi lần cập nhật người dùng
 * vẫn thấy giao diện cũ.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    // Nội dung hỏng vẫn phải hiện một thông báo - trình duyệt bắt buộc
  }
  e.waitUntil(
    self.registration.showNotification(data.title || "AIEV", {
      body: data.body || "",
      // Cùng video thì tin mới thay tin cũ, không xếp chồng
      tag: data.tag,
      renotify: Boolean(data.tag),
      icon: "/brand/app-192.png",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = tabs.find((c) => new URL(c.url).pathname === url.pathname);
      if (open) return open.focus();
      return self.clients.openWindow(url.href);
    })(),
  );
});
