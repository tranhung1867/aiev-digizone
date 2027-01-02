"use client";

/** Viết kịch bản quay dựng ngay, không cần có ý tưởng trước. */

import { ArrowLeft, Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Field } from "@/components/Field";
import { PageHeader } from "@/components/PageHeader";
import { PlanInfo } from "@/components/PlanInfo";
import { Skeleton } from "@/components/Skeleton";
import { getChannels, type Channel } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { takePrompt } from "@/lib/pastedPrompt";
import { usePlanForm } from "@/lib/usePlanForm";

export default function NewPlanPage() {
  const { t } = useT();
  const router = useRouter();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelId, setChannelId] = useState<string | null>(null);
  const form = usePlanForm(null, channelId);
  /** undefined = chưa đọc. Đọc trong effect vì lấy ra là mất */
  const [prompt, setPrompt] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setPrompt((cur) => cur ?? takePrompt());
    getChannels()
      .then((list) => {
        setChannels(list);
        if (list.length === 1) setChannelId(list[0].id);
      })
      .catch(() => {});
  }, []);

  async function onWrite() {
    const id = await form.submit();
    if (id) router.push(`/ideas/${encodeURIComponent(id)}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("plan.new")}
        actions={
          <Button variant="secondary" onClick={() => router.push("/ideas")}>
            <ArrowLeft size={15} strokeWidth={2} />
            {t("common.back-to-list")}
          </Button>
        }
      />
      {form.error && <ErrorBanner message={t("plan.error")} detail={form.error} />}
      <Card>
        {!form.templates || prompt === undefined ? (
          !form.error && <Skeleton className="h-96 w-full" />
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[var(--text-muted)]">{t("plan.intro")}</p>
            <PlanInfo
              templates={form.templates}
              template={form.template}
              facts={form.facts}
              disabled={form.busy}
              initialPrompt={prompt}
              onTemplate={form.setTemplateId}
              onFact={form.setFact}
              reload={form.loadTemplates}
            />
            <div className="grid max-w-xl grid-cols-2 gap-4">
              <Field label={t("ideas.length")} htmlFor="plan-seconds">
                <input
                  id="plan-seconds"
                  type="number"
                  className="input"
                  min={10}
                  max={600}
                  value={form.seconds}
                  disabled={form.busy}
                  onChange={(e) => form.setSeconds(e.target.value)}
                />
              </Field>
              <Field label={t("quick.channel")} htmlFor="plan-channel">
                <select
                  id="plan-channel"
                  className="input"
                  value={channelId ?? ""}
                  disabled={form.busy}
                  onChange={(e) => setChannelId(e.target.value || null)}
                >
                  <option value="">{t("ideas.all-channels")}</option>
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={form.busy || !form.ready} onClick={() => void onWrite()}>
                {form.busy ? (
                  <Loader2 size={15} strokeWidth={2} className="animate-spin" />
                ) : (
                  <Sparkles size={15} strokeWidth={2} />
                )}
                {t("plan.write")}
              </Button>
              {!form.ready && (
                <span className="text-meta text-[var(--text-muted)]">{t("plan.need-facts")}</span>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
