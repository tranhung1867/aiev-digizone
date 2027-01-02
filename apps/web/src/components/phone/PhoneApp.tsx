"use client";

/**
 * Giao diện điện thoại: bốn mục + nút làm video, mỗi màn một việc.
 *
 * Shell đổi cả khung sang component này khi usePhoneUi() đúng, nên trang dashboard
 * cùng địa chỉ KHÔNG chạy - link trong thông báo đẩy (/projects/<id>) vẫn mở
 * đúng video ở cả hai giao diện. Mọi thao tác đi qua đúng API của dashboard.
 */

import { Calendar, Lightbulb, Plus, SquarePlay, Tv, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Banner } from "@/components/Banner";
import { Button } from "@/components/Button";
import { PhoneProvider, usePhone } from "@/components/phone/context";
import { PhoneCalendar } from "@/components/phone/PhoneCalendar";
import { PhoneChannel } from "@/components/phone/PhoneChannel";
import { PhoneCreate } from "@/components/phone/PhoneCreate";
import { PhoneHome, PhoneAllVideos } from "@/components/phone/PhoneHome";
import { PhoneIdeas } from "@/components/phone/PhoneIdeas";
import { PhonePlan } from "@/components/phone/PhonePlan";
import { PhonePost } from "@/components/phone/PhonePost";
import { PhoneScript } from "@/components/phone/PhoneScript";
import { PhoneVideo } from "@/components/phone/PhoneVideo";
import { useT } from "@/lib/i18n";

const TABS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "ph.tab.video", icon: SquarePlay },
  { href: "/ideas", label: "ph.tab.ideas", icon: Lightbulb },
  { href: "/social", label: "ph.tab.calendar", icon: Calendar },
  { href: "/channels", label: "ph.tab.channel", icon: Tv },
];

function Screen({ pathname }: { pathname: string }) {
  const [first, rawId, third] = pathname.split("/").filter(Boolean);
  const id = rawId ? decodeURIComponent(rawId) : undefined;
  switch (first) {
    case "new":
      return <PhoneCreate />;
    case "ideas":
      if (id === "new") return <PhonePlan />;
      return id ? <PhoneScript key={id} id={id} /> : <PhoneIdeas />;
    case "social":
      return <PhoneCalendar />;
    case "channels":
      return <PhoneChannel />;
    case "projects":
      if (!id) return <PhoneAllVideos />;
      return third === "post" ? <PhonePost key={id} id={id} /> : <PhoneVideo key={id} id={id} />;
    default:
      return <PhoneHome />;
  }
}

function Frame({ pathname, loginExpired }: { pathname: string; loginExpired: boolean }) {
  const { t } = useT();
  const { toast } = usePhone();
  const onTab = TABS.some((x) => x.href === pathname);
  return (
    <div className="ph-app">
      {loginExpired && (
        <div className="p-4 pb-0">
          <Banner
            tone="danger"
            message={t("gate.expired")}
            actions={
              <Button small onClick={() => window.location.reload()}>
                {t("gate.relogin")}
              </Button>
            }
          />
        </div>
      )}
      <main className="ph-screen">
        <Screen pathname={pathname} />
      </main>
      {toast && (
        <p className="ph-toast" role="status">
          {toast}
        </p>
      )}
      {onTab && (
        <nav className="ph-tabs" aria-label={t("shell.tabbar-aria")}>
          {TABS.slice(0, 2).map((x) => (
            <Tab key={x.href} {...x} active={x.href === pathname} />
          ))}
          <div className="flex flex-1 justify-center">
            <Link href="/new" className="ph-plus" aria-label={t("ph.new.open")}>
              <Plus size={26} strokeWidth={2.25} aria-hidden="true" />
            </Link>
          </div>
          {TABS.slice(2).map((x) => (
            <Tab key={x.href} {...x} active={x.href === pathname} />
          ))}
        </nav>
      )}
    </div>
  );
}

function Tab({
  href,
  label,
  icon: Icon,
  active,
}: (typeof TABS)[number] & { active: boolean }) {
  const { t } = useT();
  return (
    <Link
      href={href}
      className={`ph-tab ${active ? "active" : ""}`}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={23} strokeWidth={1.9} aria-hidden="true" />
      {t(label)}
    </Link>
  );
}

export default function PhoneApp(props: { pathname: string; loginExpired: boolean }) {
  return (
    <PhoneProvider>
      <Frame {...props} />
    </PhoneProvider>
  );
}
