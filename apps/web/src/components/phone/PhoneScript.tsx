"use client";

/** Lời quay của một ý tưởng: đọc, sửa, rồi đi quay hoặc giao AI dựng luôn. */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DeleteButton } from "@/components/phone/DeleteButton";
import { usePhone } from "@/components/phone/context";
import { BigButton, Problem, TopBar } from "@/components/phone/parts";
import { Skeleton } from "@/components/Skeleton";
import { deleteIdea, getIdea, updateIdea, writeIdeaScript, type Idea } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { scriptParts } from "@/lib/ideaScript";

const PARTS = [
  { key: "opening", label: "ideas.opening", rows: 3, max: 400 },
  { key: "body", label: "ideas.body", rows: 9, max: 2600 },
  { key: "ending", label: "ideas.ending", rows: 3, max: 400 },
] as const;

type Script = Record<(typeof PARTS)[number]["key"], string>;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function PhoneScript({ id }: { id: string }) {
  const { t } = useT();
  const router = useRouter();
  const { showToast } = usePhone();
  const [idea, setIdea] = useState<Idea | null>(null);
  const [busy, setBusy] = useState<"write" | "save" | null>(null);
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);
  /** null = đang đọc, có giá trị = đang sửa */
  const [form, setForm] = useState<Script | null>(null);
  const started = useRef(false);

  async function write() {
    setBusy("write");
    setError(null);
    try {
      setIdea(await writeIdeaScript(id));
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

  async function save() {
    if (!form) return;
    setBusy("save");
    setError(null);
    try {
      setIdea(await updateIdea(id, { script: scriptParts(form).length > 0 ? form : null }));
      setForm(null);
    } catch (e) {
      setError({ title: t("ideas.save-error"), detail: errorText(e) });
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
                    setForm({ opening: script.opening, body: script.body, ending: script.ending })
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
        {!idea ? (
          !error && <Skeleton className="h-80 w-full" />
        ) : (
          <>
            <h2 className="ph-h1">{idea.title}</h2>
            {busy === "write" ? (
              <div className="ph-section" role="status">
                <p className="ph-meta">{t("ph.script.writing")}</p>
                <Skeleton className="h-56 w-full" />
              </div>
            ) : form ? (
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
                    value={form[p.key]}
                    disabled={busy !== null}
                    onChange={(e) => setForm({ ...form, [p.key]: e.target.value })}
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
            {!form && script && busy === null && (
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
    </>
  );
}
