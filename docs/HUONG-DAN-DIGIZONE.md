# Bản Digizone - cài trên máy mới và cập nhật

Repo này là bản tùy chỉnh (Digizone Việt Nam) của [notivn/AIEVv2](https://github.com/notivn/AIEVv2), giấy phép MIT giữ nguyên ở `LICENSE`. Repo để **private**, chỉ tài khoản `tranhung1867` truy cập được.

## 1. Cài trên máy mới (Windows)

Chuẩn bị một lần: Node.js 22+, Git, FFmpeg trên PATH, Google Chrome, GitHub CLI (`winget install GitHub.cli`), và đăng nhập Claude Code trên máy.

```powershell
gh auth login
gh auth setup-git
gh repo clone tranhung1867/aiev-digizone AIEV
cd AIEV
copy .env.example .env
notepad .env
```

`gh auth setup-git` là bắt buộc: repo private nên nút Cập nhật trong app cần quyền đọc GitHub qua tài khoản đã đăng nhập ở `gh`, thiếu bước này nút sẽ báo lỗi kiểm tra.

Trong `.env` điền lại các khóa (GEMINI_API_KEY...). File này **không** nằm trên GitHub, phải tự chép hoặc gõ lại trên mỗi máy.

Rồi nhấp đúp `start\start.bat`. Lần đầu script tự kiểm tra môi trường, cài thư viện, build rồi mở `http://localhost:6868`.

Những thứ **không** đi theo repo, muốn mang sang thì copy tay từ máy cũ:

| Thư mục | Nội dung |
|---|---|
| `.env` | Khóa API |
| `apps/server/data/` | Database (danh sách project, cấu hình, kết nối) |
| `video-projects/`, `outputs/` | Project và video đã dựng |
| `assets/voices/` | Giọng nhân bản (bản ghi âm giọng thật) |
| `assets/music/` (file nhạc) | Nhạc nền |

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

Chỉ làm trên **một** máy (máy chính), rồi push lên để các máy khác cập nhật bằng nút như bình thường.

```powershell
git remote add upstream https://github.com/notivn/AIEVv2.git
git fetch upstream --no-tags
git merge upstream/main
```

Nếu báo xung đột (thường ở các file đã đổi thương hiệu: skill `digizone-*`, logo, `brand.ts`, `locales/vi.ts`), mở file, giữ phần Digizone, rồi `git add` + `git commit`. Kiểm tra `npm run typecheck` và `npm run build` sạch rồi mới `git push`.

Dùng `--no-tags` để tag phiên bản của tác giả không lẫn vào repo này.
