"use client";

/**
 * Card "Góc nhìn 360" - một khối cho mỗi video 360 của project: chưa xuất thì nói
 * trước AI sẽ làm gì, xuất rồi thì liệt kê từng góc máy kèm lý do AI chọn.
 * Project không có video 360 thì card tự ẩn.
 */

import { useEffect, useState } from "react";
import { getView360Report, mediaUrl, type FileInfo, type View360Report } from "@/lib/api";
import { Banner } from "@/components/Banner";
import { Card } from "@/components/Card";
import { LinkButton } from "@/components/LinkButton";
import { Panel } from "@/components/Panel";
import { useT } from "@/lib/i18n";

/** Giây -> "1:05.4" */
function clock(sec: number): string {
  const tenths = Math.round(sec * 10);
  const m = Math.floor(tenths / 600);
  return `${m}:${((tenths % 600) / 10).toFixed(1).padStart(4, "0")}`;
}

type Shot360 = View360Report["plan"]["shots"][number];

/** Góc quay của một shot, viết thành chữ */
function useShotLabel(): (s: Shot360) => string {
  const { t, tf } = useT();
  return (s) => {
    if (s.projection === "planet") return t("view360.planet");
    const rolls = s.keyframes.map((k) => k.roll ?? 0);
    if (Math.max(...rolls) - Math.min(...rolls) >= 180) return t("view360.roll");
    const from = Math.round(s.keyframes[0].yaw);
    const to = Math.round(s.keyframes[s.keyframes.length - 1].yaw);
    return from === to ? tf("view360.dir", { yaw: from }) : tf("view360.pan", { from, to });
  };
}

function Source360({ file, version }: { file: FileInfo; version: string }) {
  const { t, tf } = useT();
  const labelOf = useShotLabel();
  const [report, setReport] = useState<View360Report | null>(null);

  useEffect(() => {
    let alive = true;
    if (!file.flatRelPath) {
      setReport(null);
      return;
    }
    getView360Report(file.relPath, version).then((r) => {
      if (alive) setReport(r);
    });
    return () => {
      alive = false;
    };
  }, [file.relPath, file.flatRelPath, version]);

  return (
    <Panel>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-sm font-medium">{file.name}</span>
        {file.flatRelPath && (
          <LinkButton
            href={`${mediaUrl(file.flatRelPath)}?v=${encodeURIComponent(version)}`}
            external
            small
          >
            {t("view360.open")}
          </LinkButton>
        )}
      </div>
      {!report && !file.flatRelPath && (
        <p className="text-meta text-[var(--text-muted)]">{t("view360.pending")}</p>
      )}
      {report && (
        <>
          <span className="text-meta text-[var(--text-muted)]">
            {tf("view360.shots", { n: report.plan.shots.length })}
          </span>
          <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {report.plan.shots.map((s) => (
              <li key={s.start} className="flex flex-col">
                <span className="text-sm">{s.reason || "-"}</span>
                <span className="text-meta text-[var(--text-muted)]">
                  {clock(s.start)} - {clock(s.end)} · {labelOf(s)}
                </span>
              </li>
            ))}
          </ul>
          {report.warnings.length > 0 && (
            <Banner tone="danger" message={report.warnings.join(" ")} />
          )}
        </>
      )}
    </Panel>
  );
}

export function Project360Card({ assets, version }: { assets: FileInfo[]; version: string }) {
  const { t } = useT();
  const files = assets.filter((f) => f.is360);
  if (files.length === 0) return null;
  return (
    <Card title={t("view360.title")}>
      <div className="flex flex-col gap-3">
        {files.map((f) => (
          <Source360 key={f.name} file={f} version={version} />
        ))}
      </div>
    </Card>
  );
}
