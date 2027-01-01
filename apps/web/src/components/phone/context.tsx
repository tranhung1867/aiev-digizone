"use client";

/** Dữ liệu dùng chung mọi màn điện thoại: kênh, video kèm trạng thái, máy tính còn bật không. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  getChannels,
  getChatSessions,
  getHealth,
  getJobs,
  getProjects,
  type Channel,
  type ChatSession,
  type Job,
  type ProjectSummary,
} from "@/lib/api";
import { useAgentEvents, useEvents, useJobEvents } from "@/lib/useEvents";
import { LAST_CHANNEL_KEY } from "@/lib/useQuickCreate";
import { videoStage, type VideoStage } from "@/lib/videoStage";

const HEALTH_POLL_MS = 30_000;
/** AI ghi file liên tục - gộp lại, đừng tải danh sách theo từng dòng */
const AGENT_REFRESH_MS = 8_000;
const TOAST_MS = 4_000;

export type PhoneVideoItem = ProjectSummary & { stage: VideoStage };

interface PhoneContextValue {
  /** null = đang tải */
  channels: Channel[] | null;
  channel: Channel | null;
  pickChannel: (id: string) => void;
  putChannel: (channel: Channel) => void;
  videos: PhoneVideoItem[] | null;
  error: string | null;
  refresh: () => Promise<void>;
  online: boolean | null;
  toast: string | null;
  showToast: (text: string) => void;
}

const Context = createContext<PhoneContextValue | null>(null);

export function usePhone(): PhoneContextValue {
  const value = useContext(Context);
  if (!value) throw new Error("usePhone phải nằm trong PhoneProvider");
  return value;
}

export function PhoneProvider({ children }: { children: ReactNode }) {
  const { resyncTick } = useEvents();
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [p, j, s] = await Promise.all([getProjects(), getJobs(100), getChatSessions()]);
      setProjects(p);
      setJobs(j);
      setSessions(s);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    getChannels()
      .then((list) => {
        setChannels(list);
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(LAST_CHANNEL_KEY);
        } catch {
          // localStorage bị chặn - dùng kênh đầu tiên
        }
        setChannelId((cur) => cur ?? saved);
      })
      .catch((e) => {
        setChannels([]);
        setError(e instanceof Error ? e.message : String(e));
      });
  }, [refresh, resyncTick]);

  useJobEvents((job) => {
    setJobs((cur) => [job, ...cur.filter((j) => j.id !== job.id)]);
    if (["done", "failed", "canceled"].includes(job.status)) void refresh();
  });
  const lastRefresh = useRef(0);
  useAgentEvents((e) => {
    if (e.kind !== "done" && Date.now() - lastRefresh.current < AGENT_REFRESH_MS) return;
    lastRefresh.current = Date.now();
    void refresh();
  });

  useEffect(() => {
    let alive = true;
    const check = () =>
      getHealth()
        .then(() => alive && setOnline(true))
        .catch(() => alive && setOnline(false));
    void check();
    const timer = setInterval(check, HEALTH_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const pickChannel = useCallback((id: string) => {
    setChannelId(id);
    try {
      localStorage.setItem(LAST_CHANNEL_KEY, id);
    } catch {
      // không nhớ được cũng không sao
    }
  }, []);

  const putChannel = useCallback((next: Channel) => {
    setChannels((cur) =>
      cur?.some((c) => c.id === next.id)
        ? cur.map((c) => (c.id === next.id ? next : c))
        : [...(cur ?? []), next]
    );
  }, []);

  const videos = useMemo(
    () => projects?.map((p) => ({ ...p, stage: videoStage(p, jobs, sessions) })) ?? null,
    [projects, jobs, sessions]
  );
  const channel = channels?.find((c) => c.id === channelId) ?? channels?.[0] ?? null;

  const value = useMemo<PhoneContextValue>(
    () => ({
      channels,
      channel,
      pickChannel,
      putChannel,
      videos,
      error,
      refresh,
      online,
      toast,
      showToast: setToast,
    }),
    [channels, channel, pickChannel, putChannel, videos, error, refresh, online, toast]
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
