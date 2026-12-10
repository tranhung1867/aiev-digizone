"use client";

import { ImageOff } from "lucide-react";
import { useState } from "react";
import { mediaUrl } from "@/lib/api";
import { useT } from "@/lib/i18n";

interface VideoStyleSampleProps {
  styleId: string;
  name: string;
  /** Class cho khung ngoài - quyết định bề rộng; chiều cao tự theo tỉ lệ 9:16 */
  className?: string;
}

/**
 * Ảnh mẫu 9:16 của một phong cách dựng, đọc từ
 * `assets/video-styles/samples/<id>.jpg` qua /media - thêm ảnh mới vào thư mục
 * đó là hiện ngay, không cần build lại web. Chưa có ảnh thì hiện khung trống.
 */
export function VideoStyleSample({ styleId, name, className = "" }: VideoStyleSampleProps) {
  const { t } = useT();
  const [missing, setMissing] = useState(false);
  const src = mediaUrl(`assets/video-styles/samples/${encodeURIComponent(styleId)}.jpg`);

  return (
    <div
      className={`relative aspect-[9/16] shrink-0 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] ${className}`}
    >
      {missing ? (
        <div className="flex h-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-[var(--text-muted)]">
          <ImageOff size={16} strokeWidth={1.5} aria-hidden />
          {t("vstyle.sample.none")}
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={name}
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setMissing(true)}
        />
      )}
    </div>
  );
}
