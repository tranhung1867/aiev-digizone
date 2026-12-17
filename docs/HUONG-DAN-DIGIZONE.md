# Bản Digizone - cài trên máy mới và cập nhật

Repo này là bản tùy chỉnh (Digizone Việt Nam) của [notivn/AIEVv2](https://github.com/notivn/AIEVv2), giấy phép MIT giữ nguyên ở `LICENSE`. Repo để **công khai**: ai cũng xem được code, nên tuyệt đối không commit `.env` hay khóa API.

## 1. Cài trên máy mới (Windows)

Chuẩn bị một lần: **Git** (để `git clone`) và đăng nhập Claude Code trên máy. Node.js, FFmpeg, Chrome không cần cài trước: lần chạy đầu script tự kiểm tra và tự cài phần còn thiếu (Node.js tải bản portable vào `.runtime\node`, không cần quyền admin).

```powershell
git clone https://github.com/tranhung1867/aiev-digizone.git AIEV
cd AIEV
copy .env.example .env
notepad .env
```

Trong `.env` điền lại các khóa (GEMINI_API_KEY...). File này **không** nằm trên GitHub, phải tự chép hoặc gõ lại trên mỗi máy.

Rồi nhấp đúp `start\start.bat`. Lần đầu script tự kiểm tra môi trường, cài thư viện, build rồi mở `http://localhost:6868`.

Ngay khi nhấp đúp `start\start.bat` lần đầu (bước cài), ngoài Desktop đã có shortcut **AI Edit Video - Digizone** (icon tròn đỏ Digizone). Từ đó chỉ cần nhấp đúp shortcut này, không phải mở thư mục nữa. Shortcut tạo cho tài khoản Windows đang dùng, không cần quyền admin; Desktop nằm trong OneDrive cũng được.

- Lỡ xóa shortcut, hoặc chuyển thư mục AIEV sang chỗ khác: nhấp đúp `start\create-shortcut.bat` để tạo lại.
- Không muốn có shortcut: cứ xóa nó đi, các lần chạy sau không tạo lại nữa.

Những thứ **không** đi theo repo, muốn mang sang thì copy tay từ máy cũ:

| Thư mục | Nội dung |
|---|---|
| `.env` | Khóa API |
| `apps/server/data/` | Database (danh sách project, cấu hình, kết nối) |
| `video-projects/`, `outputs/` | Project và video đã dựng |
| `assets/voices/` | Giọng nhân bản (bản ghi âm giọng thật) |
| `assets/music/` (file nhạc) | Nhạc nền |

### Máy đã cài bản cũ từ file ZIP

Bản ZIP không có git nên nút Cập nhật không chạy. Chuyển thư mục cũ sang bản mới một lần (giữ nguyên `.env`, project, video): tắt AIEV, chép dự phòng cả thư mục, rồi mở PowerShell trong thư mục đó và chạy:

```powershell
git init; git remote add origin https://github.com/tranhung1867/aiev-digizone.git; git fetch origin; git checkout -f -B main origin/main; npm install --include=dev
```

Sau đó chạy `start\start.bat`. Shortcut Desktop được tạo ngay đầu lần chạy này.

## 2. Cập nhật trên các máy

Repo này không gắn tag phát hành, nên kênh cập nhật mặc định tự bám nhánh `main` (hoặc chọn thẳng **Bản mới nhất (main)** trong Cấu hình, kết quả như nhau). Mỗi lần có thay đổi được đẩy lên GitHub, nút **Cập nhật** ở cuối sidebar sẽ báo có bản mới; bấm là app tự kéo code, sao lưu dữ liệu, cài lại và khởi động lại.

Chạy tay nếu cần: `update\update.bat`.

## 3. Đẩy thay đổi từ máy đang sửa code lên GitHub

```powershell
git add -A
git commit -m "feat: mô tả ngắn thay đổi"
git push
```

`.gitignore` đã chặn `.env`, database, video, outputs, cookie. Trước khi commit vẫn nên xem `git status` một lượt.

## 4. Lấy bản mới của tác giả gốc (notivn/AIEVv2)

Chỉ làm trên **một** máy (máy chính, cần đăng nhập GitHub có quyền ghi: `gh auth login` + `gh auth setup-git`), rồi push lên để các máy khác cập nhật bằng nút như bình thường.

```powershell
git remote add upstream https://github.com/notivn/AIEVv2.git
git fetch upstream --no-tags
git merge upstream/main
```

Nếu báo xung đột (thường ở các file đã đổi thương hiệu: skill `digizone-*`, logo, `brand.ts`, `locales/vi.ts`), mở file, giữ phần Digizone, rồi `git add` + `git commit`. Kiểm tra `npm run typecheck` và `npm run build` sạch rồi mới `git push`.

Dùng `--no-tags` để tag phiên bản của tác giả không lẫn vào repo này.
