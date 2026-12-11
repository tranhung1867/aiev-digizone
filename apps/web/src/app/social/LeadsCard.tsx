"use client";

import { ExternalLink, Trash2, UserPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  deleteSocialLead,
  getSocialLeads,
  socialLeadsCsvUrl,
  updateSocialLead,
  type LeadStatus,
  type SocialLead,
} from "@/lib/api";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { ErrorBanner } from "@/components/ErrorBanner";
import { IconButton } from "@/components/IconButton";
import { LinkButton } from "@/components/LinkButton";
import { Segmented } from "@/components/Segmented";
import { useT } from "@/lib/i18n";
import { PLATFORM_LABEL, errorText } from "./shared";

const STATUSES: LeadStatus[] = ["new", "contacted", "won", "lost"];

function LeadRow({ lead, onChanged }: { lead: SocialLead; onChanged: () => void }) {
  const { t, lang } = useT();
  const [note, setNote] = useState(lead.note);
  const [phone, setPhone] = useState(lead.phone ?? "");
  const [error, setError] = useState<string | null>(null);
  const locale = lang === "en" ? "en-GB" : "vi-VN";

  async function save(patch: Parameters<typeof updateSocialLead>[1]) {
    try {
      await updateSocialLead(lead.id, patch);
      setError(null);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function remove() {
    if (!window.confirm(t("social.leads.delete-confirm"))) return;
    try {
      await deleteSocialLead(lead.id);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-[var(--border)] p-3">
      <div className="flex flex-wrap items-center gap-2 text-meta">
        <span className="text-sm font-semibold">{lead.name || t("social.eng.anonymous")}</span>
        <span className="rounded-md bg-[var(--bg-subtle)] px-2 tabular-nums">{lead.score}</span>
        <span className="text-[var(--text-muted)]">
          {PLATFORM_LABEL[lead.platform as keyof typeof PLATFORM_LABEL] ?? lead.platform} ·{" "}
          {new Date(lead.createdAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}
        </span>
        {lead.url && (
          <a href={lead.url} target="_blank" rel="noreferrer" className="text-[var(--primary)]" aria-label={t("social.calendar.open")}>
            <ExternalLink size={12} strokeWidth={2} />
          </a>
        )}
        <div className="ml-auto">
          <IconButton label={t("social.leads.delete")} tone="danger" onClick={remove}>
            <Trash2 size={14} strokeWidth={2} />
          </IconButton>
        </div>
      </div>
      <p className="text-sm whitespace-pre-wrap">“{lead.message}”</p>
      {lead.need && (
        <p className="text-meta">
          <span className="text-[var(--text-muted)]">{t("social.leads.need")}:</span> {lead.need}
        </p>
      )}
      {error && <ErrorBanner message={error} />}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        <input
          className="input"
          value={phone}
          placeholder={t("social.leads.phone")}
          aria-label={t("social.leads.phone")}
          onChange={(e) => setPhone(e.target.value)}
          onBlur={() => phone !== (lead.phone ?? "") && save({ phone })}
        />
        <input
          className="input md:col-span-2"
          value={note}
          placeholder={t("social.leads.note")}
          aria-label={t("social.leads.note")}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== lead.note && save({ note })}
        />
      </div>
      <Segmented
        label={t("social.leads.status-label")}
        value={lead.status}
        onChange={(s) => save({ status: s })}
        options={STATUSES.map((s) => ({ value: s, label: t(`social.leads.status.${s}`) }))}
      />
    </li>
  );
}

/** Khách tiềm năng tự bắt từ bình luận (để lại SĐT/email, hỏi giá, xin tư vấn) */
export function LeadsCard() {
  const { t, tf } = useT();
  const [filter, setFilter] = useState<LeadStatus | "all">("all");
  const [leads, setLeads] = useState<SocialLead[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLeads((await getSocialLeads(filter)).leads);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Card
      title={tf("social.leads.title", { n: leads?.length ?? 0 })}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label={t("social.leads.status-label")}
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all" as const, label: t("social.eng.all") },
              ...STATUSES.map((s) => ({ value: s, label: t(`social.leads.status.${s}`) })),
            ]}
          />
          <LinkButton small download href={socialLeadsCsvUrl(filter)}>
            {t("social.export-csv")}
          </LinkButton>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-meta text-[var(--text-muted)]">{t("social.leads.pdpl")}</p>
        {error && <ErrorBanner message={error} />}
        {leads && leads.length === 0 && (
          <EmptyState icon={UserPlus} title={t("social.leads.empty-title")} description={t("social.leads.empty")} />
        )}
        {leads && leads.length > 0 && (
          <ul className="flex flex-col gap-2">
            {leads.map((l) => (
              <LeadRow key={`${l.id}-${l.updatedAt}`} lead={l} onChanged={load} />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
