"use client";

/** Lời quay của một ý tưởng: đọc, sửa, rồi đi quay hoặc giao AI dựng luôn. */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PlanExtras } from "@/components/phone/PlanExtras";
import { DictateButton } from "@/components/DictateButton";
import { DeleteButton } from "@/components/phone/DeleteButton";
import { usePhone } from "@/components/phone/context";
import { BigButton, Problem, Sheet, TopBar } from "@/components/phone/parts";
import { Skeleton } from "@/components/Skeleton";
import { approveIdea, deleteIdea, getIdea, updateIdea, writeIdeaScript, type Idea, type Shot } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { hasBlanks, needsApproval, scriptParts, shotTimes } from "@/lib/ideaScript";
import { usePlanJob } from "@/lib/usePlanJob";

const PARTS = [
  { key: "opening", label: "ideas.opening", rows: 3, max: 400 },
  { key: "body", label: "ideas.body", rows: 9, max: 2600 },
  { key: "ending", label: "ideas.ending", rows: 3, max: 400 },
] as const;

/** Khớp INSTRUCTION_MAX ở ideas.ts phía server */
const WISH_MAX = 500;

type Script = Record<(typeof PARTS)[number]["key"], string>;
/** Có bảng cảnh thì sửa lời của từng cảnh, không thì sửa ba phần mở / thân / kết */
type Draft = { script: Script } | { shots: Shot[] };
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function PhoneScript({ id }: { id: string }) {
  const { t } = useT();
  const router = useRouter();
  const { showToast } = usePhone();
  const [idea, setIdea] = useState<Idea | null>(null);
  const [working, setBusy] = useState<"write" | "save" | "approve" | null>(null);
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);
  /** null = đang đọc, có giá trị = đang sửa */
  const [form, setForm] = useState<Draft | null>(null);
  /** null = đóng, có giá trị = đang ghi yêu cầu sửa cho AI */
  const [wish, setWish] = useState<string | null>(null);
  const started = useRef(false);
  const job = usePlanJob(id, setIdea);
  const busy = job.running ? "write" : working;

  async function write(instruction?: string) {
    // Viết lại là soạn lại cả bảng cảnh, kẻo lời một đằng hình một nẻo
    if (idea?.plan) return job.start(instruction);
    setBusy("write");
    setError(null);
    try {
      setIdea(await writeIdeaScript(id, instruction));
    } catch (e) {
      setError({ title: t("ideas.write-error"), detail: errorText(e) });
    }
    setBusy(null);
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    getIdea(id)
      .then((i) => {
        setIdea(i);
        // Mở một ý khách hỏi ra là để lấy lời quay - chưa có thì nhờ AI viết luôn
        if (!i.script && i.status === "suggested") void write();
      })
      .catch((e) => setError({ title: t("ideas.load-error"), detail: errorText(e) }));
    // Chỉ chạy lúc mở màn; màn này gắn key theo id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function swapLine(next: Shot[]) {
    setBusy("save");
    setError(null);
    try {
      setIdea(await updateIdea(id, { plan: { shots: next } }));
      showToast(t("ph.plan.used"));
    } catch (e) {
      setError({ title: t("ideas.save-error"), detail: errorText(e) });
    }
    setBusy(null);
  }

  async function save() {
    if (!form) return;
    setBusy("save");
    setError(null);
    try {
      setIdea(
        await updateIdea(
          id,
        "shots" in form
          ? { plan: { shots: form.shots } }
          : { script: scriptParts(form.script).length > 0 ? form.script : null }
        )
      );
      setForm(null);
    } catch (e) {
      setError({ title: t("ideas.save-error"), detail: errorText(e) });
    }
    setBusy(null);
  }

  async function approve() {
    if (!idea?.script) return;
    setBusy("approve");
    setError(null);
    try {
      setIdea(await approveIdea(id, idea.script.updatedAt));
      showToast(t("ph.script.approved"));
    } catch (e) {
      setError({ title: t("ideas.approve-error"), detail: errorText(e) });
    }
    setBusy(null);
  }

  async function remove() {
    // Ý do AI gợi ra thì cất đi chứ không xóa hẳn: xóa hẳn là lần sau AI gợi lại đúng ý đó
    if (idea?.status === "suggested") await updateIdea(id, { status: "dismissed" });
    else await deleteIdea(id);
    showToast(t("ph.delete.idea-done"));
    router.push("/ideas");
  }

  const script = idea?.script ?? null;
  const plan = idea?.plan ?? null;
  const shots = form && "shots" in form ? form.shots : (plan?.shots ?? []);
  const times = shotTimes(shots);
  const waiting = !!idea && needsApproval(idea);
  return (
    <>
      <TopBar
        title={t("ph.script.title")}
        back="/ideas"
        right={
          idea &&
          !form && (
            <>
              {script && busy === null && (
                <button
                  type="button"
                  className="ph-link"
                  onClick={() =>
                    setForm(
                      plan
                        ? { shots: plan.shots }
                        : {
                            script: {
                              opening: script.opening,
                              body: script.body,
                              ending: script.ending,
                            },
                          }
                    )
                  }
                >
                  {t("ph.script.edit")}
                </button>
              )}
              <DeleteButton
                title={t("ph.delete.idea")}
                body={t(idea.status === "made" ? "ph.delete.idea-body-made" : "ph.delete.idea-body")}
                disabled={busy !== null}
                onDelete={remove}
              />
            </>
          )
        }
      />
      <div className="ph-scroll">
        {error && <Problem {...error} />}
        {job.error && <Problem title={t("plan.error")} detail={job.error} />}
        {!idea ? (
          !error && <Skeleton className="h-80 w-full" />
        ) : (
          <>
            <h2 className="ph-h1">{idea.title}</h2>
            {idea.quotes.length > 0 && !form && (
              <section className="flex flex-col gap-1">
                <h3 className="ph-eyebrow">{`${t("ideas.quotes")} (${idea.commentCount})`}</h3>
                {idea.quotes.map((q, i) => (
                  <p key={i} className="ph-meta">{`“${q}”`}</p>
                ))}
              </section>
            )}
            {waiting && script && !form && busy !== "write" && hasBlanks(script) && (
              <p className="ph-note">{t("ideas.blanks")}</p>
            )}
            {busy === "write" ? (
              <div className="ph-section" role="status">
                <p className="ph-meta">{t(job.running ? "plan.running" : "ph.script.writing")}</p>
                <Skeleton className="h-56 w-full" />
              </div>
            ) : plan ? (
              <ShotList
                shots={shots}
                times={times}
                checks={plan.checks}
                disabled={busy !== null}
                onVoice={
                  form
                    ? (at, voice) =>
                        setForm({ shots: shots.map((s, i) => (i === at ? { ...s, voice } : s)) })
                    : undefined
                }
              />
            ) : form && "script" in form ? (
              PARTS.map((p) => (
                <section key={p.key} className="ph-section">
                  <label htmlFor={`ph-${p.key}`} className="ph-eyebrow">
                    {t(p.label)}
                  </label>
                  <textarea
                    id={`ph-${p.key}`}
                    className="ph-input"
                    rows={p.rows}
                    maxLength={p.max}
                    value={form.script[p.key]}
                    disabled={busy !== null}
                    onChange={(e) => setForm({ script: { ...form.script, [p.key]: e.target.value } })}
                  />
                </section>
              ))
            ) : script ? (
              PARTS.filter((p) => script[p.key].trim()).map((p) => (
                <section key={p.key} className="flex flex-col gap-1">
                  <h3 className="ph-eyebrow">{t(p.label)}</h3>
                  <p className="whitespace-pre-line text-xl font-normal">{script[p.key]}</p>
                </section>
              ))
            ) : (
              <>
                <p className="whitespace-pre-line">{idea.angle || idea.note}</p>
                <BigButton disabled={busy !== null} onClick={() => void write()}>
                  {t("ph.script.write")}
                </BigButton>
              </>
            )}
            {plan && !form && busy !== "write" && (
              <PlanExtras
                plan={plan}
                disabled={busy !== null}
                onUse={(next) => void swapLine(next)}
              />
            )}
            {!form && busy === null && (
              <button
                type="button"
                className="ph-link self-start"
                onClick={() => router.push(`/ideas/new?idea=${encodeURIComponent(id)}`)}
              >
                {t(idea.templateId ? "ph.plan.change" : "plan.write")}
              </button>
            )}
            {!form && script && !waiting && busy === null && (
              <button
                type="button"
                className="ph-link self-start"
                onClick={() => router.push(`/m/prompter/${encodeURIComponent(id)}`)}
              >
                {t("ph.script.text-only")}
              </button>
            )}
          </>
        )}
      </div>
      {idea && busy !== "write" && (
        <footer className="ph-foot">
          {form ? (
            <>
              <BigButton tone="primary" busy={busy === "save"} onClick={() => void save()}>
                {t("common.save")}
              </BigButton>
              <BigButton disabled={busy !== null} onClick={() => setForm(null)}>
                {t("common.cancel")}
              </BigButton>
            </>
          ) : waiting ? (
            script && (
              <>
                <BigButton tone="primary" busy={busy === "approve"} onClick={() => void approve()}>
                  {t("ideas.approve")}
                </BigButton>
                <BigButton disabled={busy !== null} onClick={() => setWish("")}>
                  {t("ph.script.ask-change")}
                </BigButton>
              </>
            )
          ) : (
            <>
              {script && (
                <BigButton
                  tone="primary"
                  onClick={() => router.push(`/m/film/${encodeURIComponent(id)}`)}
                >
                  {t("ph.script.film")}
                </BigButton>
              )}
              <BigButton onClick={() => router.push(`/new?idea=${encodeURIComponent(id)}`)}>
                {t("ph.script.build")}
              </BigButton>
            </>
          )}
        </footer>
      )}
      <Sheet title={t("ph.script.ask-change")} open={wish !== null} onClose={() => setWish(null)}>
        <textarea
          className="ph-input"
          rows={4}
          maxLength={WISH_MAX}
          value={wish ?? ""}
          onChange={(e) => setWish(e.target.value)}
          placeholder={t("ideas.instruction-placeholder")}
          aria-label={t("ph.script.ask-change")}
        />
        <div className="ph-dictate">
          <DictateButton
            label={t("ph.talk")}
            onText={(said) =>
              setWish((cur) =>
                cur === null ? cur : [cur.trim(), said].filter(Boolean).join(" ").slice(0, WISH_MAX)
              )
            }
          />
        </div>
        <BigButton
          tone="primary"
          disabled={!wish?.trim()}
          onClick={() => {
            const text = wish?.trim();
            setWish(null);
            void write(text);
          }}
        >
          {t("ideas.rewrite")}
        </BigButton>
      </Sheet>
    </>
  );
}

/** Bảng cảnh để cầm đi quay: hình trước, lời sau. Có `onVoice` là đang sửa lời. */
function ShotList({
  shots,
  times,
  checks,
  disabled,
  onVoice,
}: {
  shots: Shot[];
  times: string[];
  checks: string[];
  disabled: boolean;
  onVoice?: (at: number, voice: string) => void;
}) {
  const { t } = useT();
  return (
    <>
      {shots.map((s, i) => (
        <section key={i} className="flex flex-col gap-1">
          <h3 className="ph-eyebrow">{`${times[i]}  ${s.label}`}</h3>
          {s.visual && <p className="ph-meta">{`${t("plan.col.visual")}: ${s.visual}`}</p>}
          {onVoice ? (
            <textarea
              className="ph-input"
              rows={3}
              maxLength={800}
              value={s.voice}
              disabled={disabled}
              aria-label={`${t("plan.col.voice")} ${i + 1}`}
              placeholder={t("plan.silent")}
              onChange={(e) => onVoice(i, e.target.value)}
            />
          ) : (
            s.voice && <p className="whitespace-pre-line text-xl font-normal">{s.voice}</p>
          )}
          {s.text && <p className="ph-meta">{`${t("plan.col.text")}: ${s.text}`}</p>}
        </section>
      ))}
      {checks.length > 0 && !onVoice && (
        <section className="ph-note flex flex-col gap-2">
          <h3 className="font-semibold">{t("plan.checks")}</h3>
          {checks.map((c, i) => (
            <p key={i} className="break-words">
              {c}
            </p>
          ))}
        </section>
      )}
    </>
  );
}
