import { DesktopRedirect } from "@/components/phone/DesktopRedirect";

/** "Đăng video" của giao diện điện thoại - máy tính dùng card trong trang project */
export default async function PostVideoPage({ params }: { params: Promise<{ id: string }> }) {
  return <DesktopRedirect to={`/projects/${(await params).id}`} />;
}
