"use client";

/**
 * Màn hình nhập mã truy cập, thay cho cả dashboard khi máy chủ từ chối vì thiếu
 * mã. Cần có vì ứng dụng cài trên màn hình chính iPhone có kho dữ liệu RIÊNG,
 * tách khỏi Safari: mã đã lưu trong Safari không chắc theo sang, mà mở từ icon
 * thì không có thanh địa chỉ để dán link `?t=`.
 */

import { useState, type FormEvent } from "react";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Field } from "@/components/Field";
import { saveAccessCode } from "@/lib/api";
import { useT } from "@/lib/i18n";

export function AccessGate() {
  const { t } = useT();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (await saveAccessCode(code)) {
        // Tải lại hẳn: SSE và dữ liệu các trang đều đã hỏng từ lúc chưa có mã
        window.location.reload();
        return;
      }
      setError(t("gate.wrong"));
    } catch {
      setError(t("gate.offline"));
    }
    setBusy(false);
  }

  return (
    <main className="mx-auto flex w-full max-w-[480px] flex-col gap-4 p-4">
      <Card title={t("gate.title")}>
        <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
          <p className="text-sm">{t("gate.desc")}</p>
          {error && <ErrorBanner message={error} />}
          <Field label={t("gate.label")} htmlFor="access-code" hint={t("gate.hint")}>
            <input
              id="access-code"
              className="input"
              type="password"
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={busy || !code.trim()}>
            {t("gate.submit")}
          </Button>
        </form>
      </Card>
    </main>
  );
}
