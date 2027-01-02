"use client";

/** Phần đi kèm bảng cảnh: câu mở đầu, lời kêu gọi khác, bài đăng, số liệu AI tra được. */

import { CopyButton } from "@/components/CopyButton";
import { BigButton } from "@/components/phone/parts";
import type { PlanOption, ShootPlan, Shot } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { withVoice } from "@/lib/ideaScript";

export function PlanExtras({
  plan,
  disabled,
  onUse,
}: {
  plan: ShootPlan;
  disabled: boolean;
  onUse: (shots: Shot[]) => void;
}) {
  const { t } = useT();
  const { shots } = plan;
  const firstAt = Math.max(0, shots.findIndex((s) => s.voice));
  const lastAt = Math.max(0, shots.findLastIndex((s) => s.voice));

  const options = (title: string, list: PlanOption[], at: number) =>
    list.length > 0 && (
      <Fold title={title}>
        {list.map((o, i) => (
          <div key={i} className="flex flex-col gap-2">
            <p>{o.text}</p>
            {o.note && <p className="ph-meta">{o.note}</p>}
            {o.text !== shots[at].voice && (
              <BigButton disabled={disabled} onClick={() => onUse(withVoice(shots, at, o.text))}>
                {t("plan.use")}
              </BigButton>
            )}
          </div>
        ))}
      </Fold>
    );

  return (
    <div className="flex flex-col">
      {options(t("plan.hooks"), plan.hooks, firstAt)}
      {options(t("plan.ctas"), plan.ctas, lastAt)}
      {plan.captions.length > 0 && (
        <Fold title={t("plan.captions")}>
          {plan.captions.map((c, i) => (
            <div key={i} className="flex flex-col items-start gap-2">
              <h4 className="ph-eyebrow">{c.platform}</h4>
              <p className="whitespace-pre-line break-words">{c.text}</p>
              <CopyButton value={c.text} label={t("common.copy")} />
            </div>
          ))}
        </Fold>
      )}
      {plan.sections.length > 0 && (
        <Fold title={t("plan.sections")}>
          {plan.sections.map((s, i) => (
            <div key={i} className="flex flex-col gap-1">
              <h4 className="ph-eyebrow">{s.title}</h4>
              <p className="whitespace-pre-line break-words">{s.body}</p>
            </div>
          ))}
        </Fold>
      )}
    </div>
  );
}

function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="border-b border-[var(--border)]">
      <summary className="ph-h2 cursor-pointer py-3">{title}</summary>
      <div className="flex flex-col gap-4 pb-4">{children}</div>
    </details>
  );
}
