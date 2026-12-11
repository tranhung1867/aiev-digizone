import fs from "node:fs";
import path from "node:path";
import { repoRoot } from "../config.js";
import * as appDb from "../db.js";
import { activeVideoStyleId, briefOf, projectExists, readMeta } from "../meta.js";
import { ffprobeDurationMs } from "../util.js";
import { getVideoStyle } from "../videoStyles.js";
import { leadsCountByPost, metricsFor } from "./engagement.js";
import { listPosts, type SocialPost } from "./store.js";

/**
 * Báo cáo theo video: mỗi dòng = một bài trên một tài khoản, gắn với thuộc tính
 * của video lúc dựng (phong cách, độ dài, giờ đăng) và chi phí AI của project.
 * Đây là thứ aggregator không làm được: nối "video được làm thế nào" với "video
 * chạy ra sao" để biết lần sau nên làm kiểu gì.
 */

const VN_OFFSET_MS = 7 * 3600_000;
const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export interface ReportRow {
  postId: string;
  projectId: string;
  projectName: string;
  title: string;
  platform: string;
  account: string;
  url: string | null;
  publishedAt: string;
  /** Giờ VN 0-23 */
  hour: number;
  weekday: string;
  styleId: string | null;
  styleName: string | null;
  durationSec: number | null;
  views: number;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  clicks: number;
  follows: number;
  engagementRate: number;
  leads: number;
  /** Chi phí AI cả project (USD) - chia đều cho số bài của project trong báo cáo */
  costUsd: number;
  syncedAt: string | null;
}

export interface GroupStat {
  key: string;
  label: string;
  posts: number;
  views: number;
  avgViews: number;
  avgEngagementRate: number;
  leads: number;
  costUsd: number;
  costPerLead: number | null;
}

export interface SocialReport {
  from: string;
  to: string;
  rows: ReportRow[];
  totals: { posts: number; views: number; engagements: number; leads: number; costUsd: number; avgEngagementRate: number };
  byPlatform: GroupStat[];
  byStyle: GroupStat[];
  byHour: GroupStat[];
  byDuration: GroupStat[];
  byWeekday: GroupStat[];
}

const durationCache = new Map<string, { mtimeMs: number; sec: number | null }>();

async function durationOf(outputRel: string): Promise<number | null> {
  const abs = path.join(repoRoot, outputRel);
  let st: fs.Stats;
  try {
    st = fs.statSync(abs);
  } catch {
    return durationCache.get(outputRel)?.sec ?? null;
  }
  const hit = durationCache.get(outputRel);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.sec;
  const ms = await ffprobeDurationMs(abs).catch(() => null);
  const sec = ms ? Math.round(ms / 100) / 10 : null;
  durationCache.set(outputRel, { mtimeMs: st.mtimeMs, sec });
  return sec;
}

function projectInfo(projectId: string): { name: string; styleId: string | null; styleName: string | null } {
  if (!projectExists(projectId)) return { name: projectId, styleId: null, styleName: null };
  try {
    const meta = readMeta(projectId);
    const styleId = activeVideoStyleId(briefOf(meta));
    return {
      name: typeof meta.name === "string" && meta.name ? meta.name : projectId,
      styleId,
      styleName: getVideoStyle(styleId)?.name ?? styleId,
    };
  } catch {
    return { name: projectId, styleId: null, styleName: null };
  }
}

function durationBucket(sec: number | null): { key: string; label: string } {
  if (sec == null) return { key: "unknown", label: "?" };
  if (sec < 30) return { key: "a", label: "< 30s" };
  if (sec < 60) return { key: "b", label: "30-60s" };
  if (sec < 90) return { key: "c", label: "60-90s" };
  if (sec < 180) return { key: "d", label: "90s-3p" };
  return { key: "e", label: "> 3p" };
}

function hourBucket(h: number): { key: string; label: string } {
  const start = Math.floor(h / 3) * 3;
  return { key: String(start).padStart(2, "0"), label: `${start}h-${start + 3}h` };
}

function group(rows: ReportRow[], keyOf: (r: ReportRow) => { key: string; label: string }): GroupStat[] {
  const map = new Map<string, { label: string; rows: ReportRow[] }>();
  for (const r of rows) {
    const k = keyOf(r);
    if (!map.has(k.key)) map.set(k.key, { label: k.label, rows: [] });
    map.get(k.key)!.rows.push(r);
  }
  const out: GroupStat[] = [];
  for (const [key, g] of map) {
    const views = g.rows.reduce((s, r) => s + r.views, 0);
    const leads = g.rows.reduce((s, r) => s + r.leads, 0);
    const cost = g.rows.reduce((s, r) => s + r.costUsd, 0);
    out.push({
      key,
      label: g.label,
      posts: g.rows.length,
      views,
      avgViews: Math.round(views / g.rows.length),
      avgEngagementRate: Math.round((g.rows.reduce((s, r) => s + r.engagementRate, 0) / g.rows.length) * 100) / 100,
      leads,
      costUsd: Math.round(cost * 100) / 100,
      costPerLead: leads > 0 && cost > 0 ? Math.round((cost / leads) * 100) / 100 : null,
    });
  }
  return out.sort((a, b) => b.avgViews - a.avgViews);
}

export async function buildReport(range: { from?: string; to?: string; projectId?: string }): Promise<SocialReport> {
  const to = range.to || new Date().toISOString();
  const from = range.from || new Date(Date.parse(to) - 30 * 24 * 3600_000).toISOString();
  const posts = listPosts({ from, to, projectId: range.projectId }).filter(
    (p) => p.status === "published" || p.status === "partial",
  );
  const metrics = metricsFor(posts.map((p) => p.id));
  const leadMap = leadsCountByPost();
  const usage = appDb.tokensByProject();

  // Đếm số dòng mỗi project để chia chi phí, tránh cộng trùng khi một video lên nhiều kênh
  const rowsPerProject = new Map<string, number>();
  const live = (p: SocialPost) => p.targets.filter((t) => t.status !== "failed" && t.status !== "cancelled");
  for (const p of posts) rowsPerProject.set(p.projectId, (rowsPerProject.get(p.projectId) ?? 0) + live(p).length);

  const infoCache = new Map<string, ReturnType<typeof projectInfo>>();
  const rows: ReportRow[] = [];
  for (const p of posts) {
    if (!infoCache.has(p.projectId)) infoCache.set(p.projectId, projectInfo(p.projectId));
    const info = infoCache.get(p.projectId)!;
    const when = p.scheduledFor ?? p.createdAt;
    const vn = new Date(Date.parse(when) + VN_OFFSET_MS);
    const dur = await durationOf(p.outputRel);
    const targets = live(p);
    const projectCost = usage[p.projectId]?.costUsd ?? 0;
    const share = projectCost / Math.max(1, rowsPerProject.get(p.projectId) ?? 1);
    const postLeads = leadMap.get(p.id) ?? 0;
    for (const [i, t] of targets.entries()) {
      const m = metrics.find((x) => x.postId === p.id && x.accountId === t.accountId);
      rows.push({
        postId: p.id,
        projectId: p.projectId,
        projectName: info.name,
        title: p.title || p.caption.slice(0, 80),
        platform: t.platform,
        account: t.label,
        url: m?.url ?? t.url,
        publishedAt: when,
        hour: vn.getUTCHours(),
        weekday: WEEKDAYS[vn.getUTCDay()],
        styleId: info.styleId,
        styleName: info.styleName,
        durationSec: dur,
        views: m?.views ?? 0,
        reach: m?.reach ?? 0,
        impressions: m?.impressions ?? 0,
        likes: m?.likes ?? 0,
        comments: m?.comments ?? 0,
        shares: m?.shares ?? 0,
        saves: m?.saves ?? 0,
        clicks: m?.clicks ?? 0,
        follows: m?.follows ?? 0,
        engagementRate: m?.engagementRate ?? 0,
        // Lead gắn theo bài, không theo kênh: ghi vào dòng đầu để tổng không bị nhân
        leads: i === 0 ? postLeads : 0,
        costUsd: Math.round(share * 1000) / 1000,
        syncedAt: m?.syncedAt ?? null,
      });
    }
  }

  const views = rows.reduce((s, r) => s + r.views, 0);
  const engagements = rows.reduce((s, r) => s + r.likes + r.comments + r.shares + r.saves, 0);
  const leads = rows.reduce((s, r) => s + r.leads, 0);
  const costUsd = rows.reduce((s, r) => s + r.costUsd, 0);
  return {
    from,
    to,
    rows,
    totals: {
      posts: rows.length,
      views,
      engagements,
      leads,
      costUsd: Math.round(costUsd * 100) / 100,
      avgEngagementRate: rows.length
        ? Math.round((rows.reduce((s, r) => s + r.engagementRate, 0) / rows.length) * 100) / 100
        : 0,
    },
    byPlatform: group(rows, (r) => ({ key: r.platform, label: r.platform })),
    byStyle: group(rows, (r) => ({ key: r.styleId ?? "none", label: r.styleName ?? "" })),
    byHour: group(rows, (r) => hourBucket(r.hour)),
    byDuration: group(rows, (r) => durationBucket(r.durationSec)),
    byWeekday: group(rows, (r) => ({ key: r.weekday, label: r.weekday })),
  };
}

// ------------------------------------------------------------------------ CSV

function csvCell(v: unknown): string {
  if (v == null) return "";
  let s = String(v);
  // Chặn CSV injection khi mở bằng Excel: ô bắt đầu bằng = + - @ bị coi là công thức
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV có BOM để Excel mở tiếng Việt không lỗi font */
export function toCsv(header: string[], rows: unknown[][]): string {
  return "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function reportCsv(report: SocialReport): string {
  const header = [
    "Ngày đăng",
    "Giờ (VN)",
    "Thứ",
    "Project",
    "Tiêu đề",
    "Nền tảng",
    "Tài khoản",
    "Phong cách",
    "Độ dài (giây)",
    "Lượt xem",
    "Tiếp cận",
    "Hiển thị",
    "Thích",
    "Bình luận",
    "Chia sẻ",
    "Lưu",
    "Click",
    "Theo dõi mới",
    "Tỷ lệ tương tác (%)",
    "Khách tiềm năng",
    "Chi phí AI (USD)",
    "Link",
  ];
  const rows = report.rows.map((r) => {
    const vn = new Date(Date.parse(r.publishedAt) + VN_OFFSET_MS).toISOString().slice(0, 10);
    return [
      vn,
      r.hour,
      r.weekday,
      r.projectName,
      r.title,
      r.platform,
      r.account,
      r.styleName ?? "",
      r.durationSec ?? "",
      r.views,
      r.reach,
      r.impressions,
      r.likes,
      r.comments,
      r.shares,
      r.saves,
      r.clicks,
      r.follows,
      r.engagementRate,
      r.leads,
      r.costUsd,
      r.url ?? "",
    ];
  });
  return toCsv(header, rows);
}
