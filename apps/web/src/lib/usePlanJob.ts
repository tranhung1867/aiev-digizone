"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getIdea, getIdeaPlanJob, startIdeaPlan, type Idea } from "@/lib/api";

const POLL_MS = 5000;

/**
 * Lượt AI soạn kịch bản quay dựng. Server chạy nền vài phút nên ở đây hỏi lại đều
 * đặn; mở lại trang giữa chừng vẫn thấy lượt đang chạy.
 */
export function usePlanJob(id: string, onDone: (idea: Idea) => void) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    let alive = true;
    getIdeaPlanJob(id)
      .then((job) => {
        if (!alive) return;
        setRunning(job.running);
        setError(job.error);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (!running) return;
    let alive = true;
    let timer: number;
    const check = async () => {
      try {
        const job = await getIdeaPlanJob(id);
        if (!alive) return;
        if (!job.running) {
          const idea = job.error ? null : await getIdea(id);
          if (!alive) return;
          if (idea) done.current(idea);
          setError(job.error);
          setRunning(false);
          return;
        }
      } catch {
        // Mạng chập chờn hay server đang khởi động lại - lần hỏi sau sẽ biết
      }
      if (alive) timer = window.setTimeout(check, POLL_MS);
    };
    timer = window.setTimeout(check, POLL_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [id, running]);

  const start = useCallback(
    async (instruction?: string) => {
      setError(null);
      setRunning(true);
      try {
        await startIdeaPlan(id, instruction);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setRunning(false);
      }
    },
    [id]
  );

  return { running, error, start };
}
