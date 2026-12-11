"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getProjects,
  getSocialAccounts,
  getSocialPending,
  getSocialPosts,
  getSocialStatus,
  type ProjectSummary,
  type SocialAccount,
  type SocialPost,
  type SocialStatus,
} from "@/lib/api";
import { Banner } from "@/components/Banner";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Segmented } from "@/components/Segmented";
import { useT } from "@/lib/i18n";
import { BouncerCard } from "./BouncerCard";
import { CalendarCard } from "./CalendarCard";
import { ComposeCard } from "./ComposeCard";
import { ConnectCard } from "./ConnectCard";
import { EngagementCard } from "./EngagementCard";
import { LeadsCard } from "./LeadsCard";
import { ReportCard } from "./ReportCard";
import { ReviewCard } from "./ReviewCard";
import { addDays, errorText, isInFlight, startOfWeek } from "./shared";

/** Bài đang tải lên / đang đẩy lên nền tảng thì hỏi lại sau ngần này */
const INFLIGHT_POLL_MS = 10_000;

type Tab = "calendar" | "report" | "engagement" | "leads" | "bouncer";
const TABS: Tab[] = ["calendar", "report", "engagement", "leads", "bouncer"];

export default function SocialPage() {
  const { t } = useT();
  const [status, setStatus] = useState<SocialStatus | null>(null);
  const [accounts, setAccounts] = useState<SocialAccount[] | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("calendar");
  const [pending, setPending] = useState<SocialPost[]>([]);
  // ?project=<id> từ trang project → chọn sẵn project trong biểu mẫu
  const [initialProjectId, setInitialProjectId] = useState<string | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("project");
    if (p) setInitialProjectId(p);
    const tb = new URLSearchParams(window.location.search).get("tab") as Tab | null;
    if (tb && TABS.includes(tb)) setTab(tb);
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await getSocialStatus());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  const loadAccounts = useCallback(async (refresh = false) => {
    try {
      setAccounts((await getSocialAccounts(refresh)).accounts);
      setAccountsError(null);
    } catch (e) {
      setAccountsError(errorText(e));
    }
  }, []);

  const loadPosts = useCallback(async () => {
    try {
      const r = await getSocialPosts({
        from: weekStart.toISOString(),
        to: addDays(weekStart, 7).toISOString(),
      });
      setPosts(r.posts);
    } catch (e) {
      setError(errorText(e));
    }
  }, [weekStart]);

  useEffect(() => {
    loadStatus();
    getProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, [loadStatus]);

  useEffect(() => {
    if (status?.configured) loadAccounts();
    else setAccounts(null);
  }, [status?.configured, loadAccounts]);

  useEffect(() => {
    loadPosts();
  }, [loadPosts]);

  // Bài chờ duyệt (AIEV tự tạo sau khi render Final) - luôn hiện đầu trang
  const loadPending = useCallback(async () => {
    try {
      setPending((await getSocialPending()).posts);
    } catch {
      setPending([]);
    }
  }, []);

  useEffect(() => {
    if (!status?.configured) return;
    loadPending();
    const timer = setInterval(loadPending, 30_000);
    return () => clearInterval(timer);
  }, [status?.configured, loadPending]);

  // Mở bằng link #social-review → cuộn tới khu chờ duyệt khi nó đã hiện
  useEffect(() => {
    if (pending.length === 0 || window.location.hash !== "#social-review") return;
    const timer = setTimeout(() => document.getElementById("social-review")?.scrollIntoView({ block: "start" }), 200);
    return () => clearTimeout(timer);
  }, [pending.length]);

  // Mở từ trang dự án → cuộn tới biểu mẫu (nó render sau khi tải trạng thái)
  useEffect(() => {
    if (!initialProjectId || !status?.configured || tab !== "calendar") return;
    const timer = setTimeout(
      () => document.getElementById("social-compose")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      300,
    );
    return () => clearTimeout(timer);
  }, [initialProjectId, status?.configured, tab]);

  // Còn bài đang chuyển động → hỏi lại định kỳ tới khi xong
  useEffect(() => {
    if (!posts.some((p) => isInFlight(p.status))) return;
    const timer = setInterval(loadPosts, INFLIGHT_POLL_MS);
    return () => clearInterval(timer);
  }, [posts, loadPosts]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("nav.social")}
        hint={{ titleKey: "help.social.title", bodyKey: "help.social.body" }}
        subtitle={t("social.subtitle")}
      />

      {error && <ErrorBanner message={t("social.load-error")} detail={error} />}

      {status && (
        <ConnectCard
          status={status}
          accounts={accounts}
          accountsError={accountsError}
          onChanged={loadStatus}
          onRefreshAccounts={() => loadAccounts(true)}
        />
      )}

      {status?.configured && (
        <>
          <ReviewCard
            posts={pending}
            projects={projects}
            onChanged={() => {
              loadPending();
              loadPosts();
            }}
          />
          <Segmented
            label={t("social.tabs")}
            value={tab}
            onChange={setTab}
            options={TABS.map((v) => ({ value: v, label: t(`social.tab.${v}`) }))}
          />
          {tab === "report" && <ReportCard />}
          {tab === "engagement" && <EngagementCard />}
          {tab === "leads" && <LeadsCard />}
          {tab === "bouncer" && <BouncerCard />}
        </>
      )}

      {status?.configured && tab === "calendar" && (
        <>
          <Banner tone="muted" message={t("social.offline-note")} />
          {/* Lịch rộng hết hàng (7 cột cần chỗ), biểu mẫu đăng ngay bên dưới */}
          <CalendarCard
            weekStart={weekStart}
            posts={posts}
            projects={projects}
            onWeekChange={(d) => setWeekStart(startOfWeek(d))}
            onChanged={loadPosts}
          />
          <div id="social-compose" className="max-w-3xl scroll-mt-4">
            <ComposeCard
              projects={projects}
              accounts={accounts ?? []}
              initialProjectId={initialProjectId}
              onPosted={loadPosts}
            />
          </div>
        </>
      )}
    </div>
  );
}
