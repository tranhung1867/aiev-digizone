"use client";

import { BarChart3, ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  getSocialReport,
  socialReportCsvUrl,
  syncSocialEngagement,
  type SocialGroupStat,
  type SocialReport,
} from "@/lib/api";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { ErrorBanner } from "@/components/ErrorBanner";
import { IconButton } from "@/components/IconButton";
import { LinkButton } from "@/components/LinkButton";
import { Segmented } from "@/components/Segmented";
import { StatTile } from "@/components/StatTile";
import { useT } from "@/lib/i18n";
import { PLATFORM_LABEL, errorText } from "./shared";

type Range = "7" | "30" | "90";

const fmt = (n: number) => n.toLocaleString("vi-VN");
const usd = (n: number) => `$${n.toFixed(2)}`;

function GroupTable({ title, rows, labelOf }: { title: string; rows: SocialGroupStat[]; labelOf?: (r: SocialGroupStat) => string }) {
  const { t } = useT();
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold">{title}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-meta">
          <thead className="text-[var(--text-muted)]">
            <tr className="text-left">
              <th className="py-1 pr-2 font-medium">{t("social.report.col.group")}</th>
              <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.posts")}</th>
              <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.avg-views")}</th>
              <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.er")}</th>
              <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.leads")}</th>
              <th className="py-1 text-right font-medium">{t("social.report.col.cpl")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-[var(--border)]">
                <td className="py-1 pr-2">{labelOf ? labelOf(r) : r.label || t("social.report.none")}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{r.posts}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{fmt(r.avgViews)}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{r.avgEngagementRate}%</td>
                <td className="py-1 pr-2 text-right tabular-nums">{r.leads}</td>
                <td className="py-1 text-right tabular-nums">{r.costPerLead == null ? "-" : usd(r.costPerLead)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Báo cáo theo video: số liệu từng bài nối với cách video được làm */
export function ReportCard() {
  const { t, tf } = useT();
  const [range, setRange] = useState<Range>("30");
  const [report, setReport] = useState<SocialReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const q = useCallback(() => {
    const to = new Date();
    const from = new Date(to.getTime() - Number(range) * 24 * 3600_000);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [range]);

  const load = useCallback(async () => {
    try {
      setReport(await getSocialReport(q()));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [q]);

  useEffect(() => {
    load();
  }, [load]);

  async function sync(postId: string) {
    if (busy) return;
    setBusy(postId);
    try {
      await syncSocialEngagement(postId);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const rows = [...(report?.rows ?? [])].sort((a, b) => b.views - a.views);

  return (
    <Card
      title={t("social.report.title")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label={t("social.report.range")}
            value={range}
            onChange={setRange}
            options={[
              { value: "7", label: tf("social.report.days", { n: 7 }) },
              { value: "30", label: tf("social.report.days", { n: 30 }) },
              { value: "90", label: tf("social.report.days", { n: 90 }) },
            ]}
          />
          <LinkButton small download href={socialReportCsvUrl(q())}>
            {t("social.export-csv")}
          </LinkButton>
        </div>
      }
    >
      {error && <ErrorBanner message={error} />}
      {report && report.rows.length === 0 && (
        <EmptyState icon={BarChart3} title={t("social.report.empty-title")} description={t("social.report.empty")} />
      )}
      {report && report.rows.length > 0 && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <StatTile label={t("social.report.total.posts")} value={report.totals.posts} />
            <StatTile label={t("social.report.total.views")} value={fmt(report.totals.views)} />
            <StatTile label={t("social.report.total.er")} value={`${report.totals.avgEngagementRate}%`} />
            <StatTile label={t("social.report.total.leads")} value={report.totals.leads} />
            <StatTile
              label={t("social.report.total.cost")}
              value={usd(report.totals.costUsd)}
              sub={
                report.totals.leads > 0
                  ? tf("social.report.cpl", { v: usd(report.totals.costUsd / report.totals.leads) })
                  : undefined
              }
            />
          </div>
          <p className="text-meta text-[var(--text-muted)]">{t("social.report.note")}</p>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <GroupTable
              title={t("social.report.by-platform")}
              rows={report.byPlatform}
              labelOf={(r) => PLATFORM_LABEL[r.key as keyof typeof PLATFORM_LABEL] ?? r.key}
            />
            <GroupTable title={t("social.report.by-style")} rows={report.byStyle} />
            <GroupTable title={t("social.report.by-hour")} rows={report.byHour} />
            <GroupTable title={t("social.report.by-duration")} rows={report.byDuration} />
            <GroupTable title={t("social.report.by-weekday")} rows={report.byWeekday} />
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">{t("social.report.by-post")}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-meta">
                <thead className="text-[var(--text-muted)]">
                  <tr className="text-left">
                    <th className="py-1 pr-2 font-medium">{t("social.report.col.video")}</th>
                    <th className="py-1 pr-2 font-medium">{t("social.report.col.platform")}</th>
                    <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.views")}</th>
                    <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.likes")}</th>
                    <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.comments")}</th>
                    <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.shares")}</th>
                    <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.er")}</th>
                    <th className="py-1 pr-2 text-right font-medium">{t("social.report.col.leads")}</th>
                    <th className="py-1" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.postId}-${r.platform}-${r.account}`} className="border-t border-[var(--border)]">
                      <td className="max-w-64 py-1 pr-2">
                        <p className="truncate font-medium" title={r.title}>
                          {r.projectName}
                        </p>
                        <p className="truncate text-[var(--text-muted)]">
                          {[r.styleName, r.durationSec != null ? `${Math.round(r.durationSec)}s` : null, `${r.weekday} ${r.hour}h`]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </td>
                      <td className="py-1 pr-2">{PLATFORM_LABEL[r.platform]}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{fmt(r.views)}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{fmt(r.likes)}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{fmt(r.comments)}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{fmt(r.shares)}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{r.engagementRate}%</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{r.leads}</td>
                      <td className="py-1">
                        <div className="flex items-center justify-end gap-1">
                          {r.url && (
                            <a href={r.url} target="_blank" rel="noreferrer" className="text-[var(--primary)]" aria-label={t("social.calendar.open")}>
                              <ExternalLink size={14} strokeWidth={2} />
                            </a>
                          )}
                          <IconButton label={t("social.report.sync")} onClick={() => sync(r.postId)} disabled={busy === r.postId}>
                            <RefreshCw size={14} strokeWidth={2} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
