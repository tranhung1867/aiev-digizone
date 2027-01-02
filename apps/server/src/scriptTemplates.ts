import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { paths } from "./config.js";
import { HttpError, ensureDir, nowIso } from "./util.js";

/**
 * MẪU KỊCH BẢN QUAY DỰNG: các ô thông tin cần điền + cách viết (prompt) + có tra web không.
 *
 * Mẫu có sẵn nằm trong code, chỉ đọc; muốn sửa thì nhân bản. Mẫu của người dùng ở
 * data/script-templates.json (gitignore): prompt họ dán vào có thể là của người khác.
 */

export interface ScriptTemplate {
  id: string;
  name: string;
  /** Tên các ô người dùng điền cho từng video */
  fields: string[];
  guide: string;
  /** Cho AI tra web khi soạn */
  research: boolean;
  builtin: boolean;
  updatedAt: string | null;
}

const NAME_MAX = 100;
const GUIDE_MAX = 40_000;
const FIELDS_MAX = 40;

const BUILTIN: ScriptTemplate[] = [
  {
    id: "san-pham-dich-vu",
    name: "Sản phẩm, dịch vụ",
    research: false,
    fields: [
      "Sản phẩm hoặc dịch vụ",
      "Khách mục tiêu",
      "Vấn đề khách đang gặp",
      "Điểm khác biệt có thật",
      "Giá, ưu đãi",
      "Bằng chứng (số liệu, khách đã làm, chứng nhận)",
      "Người, địa điểm, cảnh quay được",
      "Việc muốn khách làm, thông tin liên hệ",
      "Nền tảng đăng",
    ],
    guide: `Vai trò: đạo diễn kiêm biên kịch video quảng cáo ngắn. Mục tiêu: giữ người xem ở 3 giây đầu, làm rõ một lợi ích, khiến người xem nhắn tin hoặc gọi.

Các bước:
1. Chọn góc bán. Đề xuất 3 góc khác nhau, mỗi góc ghi khách nào, chạm vào vấn đề gì, bằng chứng nào. Chọn góc mạnh nhất, giải thích trong 2 câu.
2. Viết 7 câu mở đầu, tối đa 12 chữ, mỗi câu một kiểu: con số, câu hỏi chạm vấn đề, đối lập, kể chuyện, sai lầm thường gặp, kết quả trước, nói thẳng.
3. Viết bảng cảnh theo thứ tự: mở đầu, vấn đề, giải pháp đang hoạt động, bằng chứng, kêu gọi. Chỉ dùng người và địa điểm quay được. Mỗi cảnh đúng một ý.
4. Viết 5 lời kêu gọi từ nhẹ tới mạnh: xin tài liệu, hỏi giá, tư vấn riêng, đặt lịch, mua ngay. Chỉ nói khan hiếm khi có thật.
5. Viết bài đăng cho TikTok (ngắn), Facebook (kể chuyện), Zalo (gọn, đủ thông tin), kèm 5 đến 8 hashtag.
6. Tự đọc lại như một khách khó tính: nêu 3 điểm yếu của kịch bản và cách sửa.

Cách viết: câu ngắn xen câu dài, giọng người trong nghề đang nói chuyện. Thay lời khen chung chung bằng chi tiết cụ thể nhìn thấy được. Không nói lại điều hình đã cho thấy.
Không dùng: cam kết, đảm bảo 100%, rẻ nhất, tốt nhất, số một.`,
    builtin: true,
    updatedAt: null,
  },
  {
    id: "nha-pho",
    name: "Bán nhà phố",
    research: true,
    fields: [
      "Địa chỉ (số nhà, đường, phường, tỉnh/thành)",
      "Hẻm hay mặt tiền, độ rộng, cách đường chính bao xa",
      "Diện tích đất trên sổ, ngang x dài, diện tích sàn",
      "Số tầng, phòng ngủ, WC, hướng nhà",
      "Năm xây, tình trạng nhà",
      "Pháp lý (sổ, hoàn công, lộ giới)",
      "Giá chào, mức thương lượng",
      "Đang ở, cho thuê (giá thuê) hay bỏ trống",
      "Điểm mạnh",
      "Điểm yếu",
      "Khách mục tiêu",
      "Ảnh, cảnh quay đã có",
      "Người liên hệ, số điện thoại",
      "Nền tảng đăng",
    ],
    guide: `Vai trò: đạo diễn video nhà đất kiêm người thẩm định giá, hiểu thị trường nhà phố Việt Nam. Người mua sợ nhất mua hớ và dính pháp lý, nên video phải chứng minh bằng vị trí và đơn giá, không bằng lời khen.

Các bước:
1. Tra vị trí theo địa chỉ. Tiện ích trong 500 m, 1 km, 2 km. Trục đường, cầu, ga metro, bến xe; thời gian đi lại là ước tính và ghi rõ giờ nào. Hạ tầng sắp có: ghi nguồn, ngày đăng, đang ở giai đoạn đề xuất, đã duyệt hay đã khởi công, gắn [CẦN KIỂM TRA] và đưa vào checks.
2. So đơn giá.
   - Đơn giá gộp = giá chào / diện tích đất trên sổ. Đất ngoài sổ hoặc dính lộ giới tách riêng, không cộng.
   - Giá trị nhà còn lại = diện tích sàn x đơn giá xây mới x phần trăm còn lại. Chưa có số thì giả định 8 triệu/m² sàn, khấu hao đều trong 50 năm, và ghi rõ đó là giả định.
   - Đơn giá đất thuần = (giá chào - giá trị nhà còn lại) / diện tích đất trên sổ.
   - Tìm 3 đến 8 tin rao gần nhất, cùng loại hẻm hoặc mặt tiền. Mỗi tin ghi vị trí, diện tích, giá, đơn giá, nguồn, ngày đăng. Nói rõ đây là giá rao, giá bán thật thường thấp hơn.
   - Kết luận thật: thấp hơn từ 10% thì lấy giá làm trục chính; ngang thì bán bằng pháp lý, kết cấu, dòng tiền; cao hơn thì KHÔNG nói rẻ, nêu lý do và báo người bán cân nhắc lại giá.
3. Đề xuất 3 góc bán, mỗi góc ghi khách nào, nỗi lo nào, bằng chứng nào. Chọn một, giải thích trong 2 câu.
4. Viết 7 câu mở đầu, tối đa 12 chữ, mỗi câu một kiểu: con số, câu hỏi, đối lập, kể chuyện, cảnh báo sai lầm, nhìn từ tương lai, nói thẳng cho nhà đầu tư. Không mở bằng lời chào.
5. Viết bảng cảnh đi từ ngoài vào trong, mỗi lớp một ý: mở đầu; toàn cảnh khu vực (vị trí); tiện ích và hạ tầng (cuộc sống); đường vào, hẻm (sự yên tâm); mặt tiền kèm đơn giá (giá trị); bên trong theo đường đi, phòng khách tới sân thượng; 2 đến 3 cận cảnh đáng giá rồi kêu gọi. Với video 60 giây: mở 3 giây, khu vực và tiện ích 12 giây, đường vào và mặt tiền 15 giây, bên trong 20 giây, cận cảnh và kêu gọi 10 giây. Độ dài khác thì chia theo tỉ lệ.
6. Viết 5 lời kêu gọi: nhận bảng so sánh giá, nhận hồ sơ pháp lý, khan hiếm (chỉ khi có thật), hẹn giờ xem nhà, trao đổi bài toán đầu tư.
7. Viết bài đăng cho TikTok (ngắn), Facebook (kể chuyện), Zalo (gọn), kèm 5 đến 8 hashtag.
8. Viết ghi chú cho người bán: điểm yếu phải nói khi khách hỏi, cảnh cần quay thêm.
9. Tự đọc lại như khách khó tính và như luật sư, sửa xong mới trả. Nêu 3 điểm yếu còn lại và cách vá.

Được làm: chọn giờ và góc quay đẹp, đưa điểm mạnh lên trước, nói điểm yếu từ một góc có thật (hẻm nhỏ nhưng yên tĩnh, nhà cũ nên giá chủ yếu là đất), nói tiềm năng có điều kiện (khi tuyến đường hoàn thành).
Không được làm: làm tròn có lợi số đo, khoảng cách, số phút, giá thuê; nói quy hoạch là chắc chắn; giấu lộ giới, tranh chấp, quy hoạch treo; quay rõ thông tin cá nhân trên sổ, biển số xe, mặt hàng xóm.
Không dùng: cam kết, đảm bảo, rẻ nhất, tốt nhất, lợi nhuận khủng. Các từ đẹp, rộng, thoáng, sang, tiện: cả bài dùng mỗi từ tối đa một lần, thay bằng chi tiết đo được hoặc nhìn thấy được.`,
    builtin: true,
    updatedAt: null,
  },
];

const file = (): string => path.join(paths.dataDir, "script-templates.json");

function readOwn(): ScriptTemplate[] {
  if (!fs.existsSync(file())) return [];
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file(), "utf8"));
    if (Array.isArray(raw)) return raw as ScriptTemplate[];
  } catch {
    // rơi xuống lỗi chung bên dưới
  }
  throw new HttpError(500, "TEMPLATES_INVALID", `File mẫu kịch bản bị hỏng: ${file()}`);
}

function writeOwn(list: ScriptTemplate[]): void {
  ensureDir(paths.dataDir);
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file());
}

/** Mẫu của người dùng đứng trước */
export const listTemplates = (): ScriptTemplate[] => [...readOwn(), ...BUILTIN];

export function getTemplate(id: string): ScriptTemplate {
  const found = listTemplates().find((t) => t.id === id);
  if (!found) throw new HttpError(404, "TEMPLATE_NOT_FOUND", "Mẫu kịch bản này không còn. Chọn mẫu khác.");
  return found;
}

function contentOf(body: Record<string, unknown>): Omit<ScriptTemplate, "id" | "builtin"> {
  const name = typeof body.name === "string" ? body.name.trim().slice(0, NAME_MAX) : "";
  const guide = typeof body.guide === "string" ? body.guide.trim() : "";
  if (!name) throw new HttpError(400, "INVALID_NAME", "Mẫu chưa có tên");
  if (!guide) throw new HttpError(400, "INVALID_GUIDE", "Mẫu chưa có phần cách viết");
  // Báo chứ không cắt: cắt ngầm là mất đúng các điều cấm thường nằm ở cuối prompt
  if (guide.length > GUIDE_MAX) {
    throw new HttpError(400, "GUIDE_TOO_LONG", `Phần cách viết tối đa ${GUIDE_MAX} ký tự`);
  }
  const fields = (Array.isArray(body.fields) ? body.fields : [])
    .filter((f): f is string => typeof f === "string")
    .map((f) => f.trim().slice(0, 200))
    .filter(Boolean);
  return {
    name,
    guide,
    fields: [...new Set(fields)].slice(0, FIELDS_MAX),
    research: body.research === true,
    updatedAt: nowIso(),
  };
}

export function createTemplate(body: Record<string, unknown>): ScriptTemplate {
  const template = { ...contentOf(body), id: nanoid(10), builtin: false };
  writeOwn([template, ...readOwn()]);
  return template;
}

function assertOwn(id: string): void {
  if (getTemplate(id).builtin) {
    throw new HttpError(409, "TEMPLATE_BUILTIN", "Mẫu có sẵn không sửa được. Nhân bản rồi sửa bản sao.");
  }
}

export function updateTemplate(id: string, body: Record<string, unknown>): ScriptTemplate {
  assertOwn(id);
  const template = { ...contentOf(body), id, builtin: false };
  writeOwn(readOwn().map((t) => (t.id === id ? template : t)));
  return template;
}

export function deleteTemplate(id: string): void {
  assertOwn(id);
  writeOwn(readOwn().filter((t) => t.id !== id));
}
