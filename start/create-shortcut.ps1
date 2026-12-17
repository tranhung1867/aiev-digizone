# Tạo shortcut "AI Edit Video - Digizone" ngoài Desktop, trỏ vào start\start.bat
# và dùng icon start\aiev.ico.
#
# - start.ps1 gọi script này ngay bước đầu tiên, nên lần chạy start.bat đầu
#   tiên sau khi clone (tức là lúc cài) là có shortcut. Các lần sau: shortcut
#   đúng rồi thì không làm gì, sai (thư mục AIEV bị chuyển chỗ, icon đổi) thì
#   sửa lại.
# - Người dùng tự XÓA shortcut thì không tạo lại nữa (nhớ ở .aiev\shortcut.json).
#   Muốn có lại: nhấp đúp start\create-shortcut.bat (chạy với -Force).
# - Không cần quyền admin: chỉ ghi vào Desktop của người dùng hiện tại.
param([switch]$Force)

$ErrorActionPreference = "Stop"
$root   = Split-Path -Parent $PSScriptRoot
$bat    = Join-Path $root "start\start.bat"
$ico    = Join-Path $root "start\aiev.ico"
$name   = "AI Edit Video - Digizone.lnk"
$marker = Join-Path $root ".aiev\shortcut.json"

try {
    # GetFolderPath chứ không ghép $HOME\Desktop: máy bật OneDrive Backup thì
    # Desktop thật nằm ở ...\OneDrive\Desktop.
    $desktop = [Environment]::GetFolderPath("Desktop")
    if (-not $desktop -or -not (Test-Path $desktop)) { return }
    $lnk = Join-Path $desktop $name

    if (-not $Force -and (Test-Path $marker) -and -not (Test-Path $lnk)) {
        $prev = $null
        try { $prev = (Get-Content $marker -Raw | ConvertFrom-Json).path } catch { }
        # Đã tạo ở đúng chỗ này rồi mà giờ không còn -> người dùng tự xóa, tôn trọng.
        if ($prev -eq $lnk) { return }
    }

    $shell = New-Object -ComObject WScript.Shell
    $sc = $shell.CreateShortcut($lnk)   # mở shortcut cũ nếu đã có
    $iconLoc = "$ico,0"
    $same = (Test-Path $lnk) -and
            ($sc.TargetPath -eq $bat) -and
            ($sc.WorkingDirectory -eq $root) -and
            ($sc.IconLocation -eq $iconLoc)
    if ($same -and -not $Force) { return }

    $sc.TargetPath       = $bat
    $sc.WorkingDirectory = $root
    $sc.IconLocation     = $iconLoc
    $sc.Description      = "Mở AI Edit Video (Digizone) - http://localhost:6868"
    $sc.WindowStyle      = 1
    $sc.Save()

    New-Item -ItemType Directory -Force -Path (Split-Path $marker) | Out-Null
    # Ghi không BOM (cùng lý do với .aiev\run.json trong start.ps1)
    [IO.File]::WriteAllText($marker, (@{ path = $lnk } | ConvertTo-Json))
    Write-Host "  [OK] Đã tạo shortcut ngoài Desktop: $name" -ForegroundColor Green
} catch {
    # Shortcut chỉ là tiện ích - lỗi ở đây không được làm hỏng việc khởi động.
    Write-Host "  [!] Không tạo được shortcut Desktop: $($_.Exception.Message)" -ForegroundColor Yellow
}
