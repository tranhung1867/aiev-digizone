"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createIdea,
  getIdea,
  getScriptTemplates,
  startIdeaPlan,
  updateIdea,
  type ScriptTemplate,
} from "@/lib/api";
import { hasFacts } from "@/lib/ideaScript";

const textOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Viết kịch bản quay dựng không cần có ý tưởng trước: ý được tạo ngầm lúc bấm soạn.
 * `ideaId` có sẵn thì điền tiếp cho ý đó.
 */
export function usePlanForm(ideaId: string | null, channelId: string | null) {
  const [templates, setTemplates] = useState<ScriptTemplate[] | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [facts, setFacts] = useState<Record<string, string>>({});
  const [seconds, setSeconds] = useState("60");
  /** Ý này đã có bảng cảnh, soạn nữa là thay hết */
  const [rewriting, setRewriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Ý đã lưu - bấm lại sau khi lỗi thì dùng tiếp, không tạo ý thứ hai */
  const [savedId, setSavedId] = useState(ideaId);

  const loadTemplates = useCallback(async () => {
    const list = await getScriptTemplates();
    setTemplates(list);
    return list;
  }, []);

  useEffect(() => {
    Promise.all([loadTemplates(), ideaId ? getIdea(ideaId) : null])
      .then(([list, idea]) => {
        // Mẫu của người dùng đứng đầu danh sách nên được chọn sẵn
        setTemplateId(list.find((x) => x.id === idea?.templateId)?.id ?? list[0]?.id ?? null);
        if (!idea) return;
        setRewriting(!!idea.plan);
        setFacts(idea.facts);
        setSeconds(String(idea.seconds));
      })
      .catch((e) => setError(textOf(e)));
  }, [ideaId, loadTemplates]);

  const template = templates?.find((x) => x.id === templateId) ?? null;

  /** id của ý đang được soạn. null = lỗi, đã ghi vào `error` */
  async function submit(): Promise<string | null> {
    if (!template) return null;
    setBusy(true);
    setError(null);
    try {
      const input = { templateId: template.id, facts, seconds: Number(seconds) || undefined };
      let id = savedId;
      if (id) await updateIdea(id, ideaId ? input : { ...input, channelId });
      else id = (await createIdea({ ...input, channelId })).id;
      setSavedId(id);
      await startIdeaPlan(id);
      return id;
    } catch (e) {
      setError(textOf(e));
      setBusy(false);
      return null;
    }
  }

  return {
    templates,
    loadTemplates,
    template,
    setTemplateId,
    facts,
    setFact: (field: string, value: string) => setFacts((cur) => ({ ...cur, [field]: value })),
    seconds,
    setSeconds,
    rewriting,
    busy,
    error,
    ready: !!template && hasFacts(template.fields, facts),
    submit,
  };
}
