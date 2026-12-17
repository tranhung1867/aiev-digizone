# Bảo đảm có Node.js 22+ trước mọi thứ khác (start.ps1, update.ps1 dot-source file này).
#
# Vì sao không để doctor.mjs lo: doctor CHẠY BẰNG Node, máy mới chưa có Node
# thì doctor không bao giờ chạy được -> đây là bước "con gà quả trứng" phải
# viết bằng PowerShell thuần.
#
# Cách cài: tải bản Node portable (zip chính thức từ nodejs.org) vào
# <repo>\.runtime\node - đúng nguyên tắc "mọi thứ dự án tự tải về đều nằm
# trong .runtime" của doctor.mjs. Không cần quyền admin, không đụng Node của
# hệ thống, xóa thư mục dự án là sạch. Máy đã có Node 22+ trên PATH thì dùng
# luôn, không tải gì.

function Get-AievNodeMajor {
    try {
        $v = (& node --version 2>$null)
        if ($v -match "^v(\d+)\.") { return [int]$Matches[1] }
    } catch { }
    return 0
}

# Ghi .runtime\node vào PATH của TÀI KHOẢN (HKCU, không cần admin) để mở cửa
# sổ terminal mới gõ được `node`, `npm` và `claude` (doctor cài Claude Code
# bằng npm -g, nên lệnh `claude` nằm chung thư mục này - người dùng cần nó để
# chạy `claude` -> /login). Chỉ thêm, không xóa gì của PATH cũ.
function Add-AievNodeToUserPath([string]$dir) {
    try {
        $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
        $parts = @($userPath -split ";" | Where-Object { $_ })
        if ($parts -notcontains $dir) {
            [Environment]::SetEnvironmentVariable("Path", (@($dir) + $parts) -join ";", "User")
        }
    } catch { }
}

function Use-AievNode {
    param([Parameter(Mandatory = $true)][string]$Root)

    $nodeDir = Join-Path $Root ".runtime\node"

    # 1. Bản portable đã tải lần trước -> đưa lên đầu PATH của tiến trình này.
    #    Cửa sổ log (Start-Process cmd) và mọi tiến trình con kế thừa PATH này.
    if (Test-Path (Join-Path $nodeDir "node.exe")) {
        $env:Path = "$nodeDir;$env:Path"
        Add-AievNodeToUserPath $nodeDir
    }
    if ((Get-AievNodeMajor) -ge 22) { return $true }

    # 2. Chưa có (hoặc quá cũ) -> tải bản LTS mới nhất.
    Write-Host "  -> Máy chưa có Node.js 22+ - đang tự tải bản Node 24 vào .runtime\node (khoảng 30MB, không cần admin)..." -ForegroundColor Cyan
    try {
        # PowerShell 5.1 mặc định chưa bật TLS 1.2 -> nodejs.org từ chối kết nối
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $ProgressPreference = "SilentlyContinue"   # thanh tiến trình làm Invoke-WebRequest chậm gấp chục lần

        $arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
        $index = Invoke-RestMethod -UseBasicParsing -Uri "https://nodejs.org/dist/index.json" -TimeoutSec 30
        # Ghim theo major mà CI kiểm (Node 22 + 24, xem .github/workflows), KHÔNG lấy
        # LTS mới nhất: major mới hơn có thể chưa có bản dựng sẵn better-sqlite3 ->
        # npm đòi Visual Studio để biên dịch, máy mới không có là cài hỏng.
        $rel = $null
        foreach ($major in 24, 22) {
            $rel = $index | Where-Object {
                $_.version.StartsWith("v$major.") -and ($_.files -contains "win-$arch-zip")
            } | Select-Object -First 1
            if ($rel) { break }
        }
        if (-not $rel) { throw "không tìm thấy bản LTS cho win-$arch" }

        $name = "node-$($rel.version)-win-$arch"
        $tmp  = Join-Path $Root ".runtime\tmp"
        New-Item -ItemType Directory -Force -Path $tmp | Out-Null
        $zip  = Join-Path $tmp "$name.zip"
        $work = Join-Path $tmp "node-unzip"

        Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$($rel.version)/$name.zip" -OutFile $zip -TimeoutSec 600
        Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
        Expand-Archive -Path $zip -DestinationPath $work -Force

        Remove-Item $nodeDir -Recurse -Force -ErrorAction SilentlyContinue
        Move-Item (Join-Path $work $name) $nodeDir
        Remove-Item $zip, $work -Recurse -Force -ErrorAction SilentlyContinue

        $env:Path = "$nodeDir;$env:Path"
        Add-AievNodeToUserPath $nodeDir
        $major = Get-AievNodeMajor
        if ($major -ge 22) {
            Write-Host "  [OK] Đã cài Node.js $($rel.version) vào .runtime\node" -ForegroundColor Green
            return $true
        }
        throw "node.exe sau khi giải nén không chạy được"
    } catch {
        Write-Host "  [LOI] Không tự cài được Node.js: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host "        Cài tay tại https://nodejs.org (bản LTS, 22 trở lên) rồi chạy lại." -ForegroundColor Red
        return $false
    }
}
