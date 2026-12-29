#requires -Version 5.1
[CmdletBinding()]
param([string]$ModsPath, [switch]$Uninstall, [switch]$Ensure,
      [ValidateSet('Auto','Install','Update')][string]$Mode='Auto')

$ErrorActionPreference = 'Stop'
$utf8 = [Text.UTF8Encoding]::new($false)
if ($Ensure) { [Console]::OutputEncoding = $utf8 }
$productVersion = '2.3.0'
$station = 'ViceWaveStation'
$backupName = '.GDRadio-backup-v1'
$gdFiles = @('GDRadio.asi','GDRadio.ini')
$waveFiles = @('ViceWave.ini',"$station/station.ini","$station/logo.png",'ViceWaveStandalone.asi',
               'ViceWave-LICENSE.txt','ViceWave-NOTICES.txt')
$appLogo = "$station/app.png"
$fontFiles = @('SourceHanSansSC-Medium.otf','SourceHanSans-LICENSE.txt')
$hookFiles = @('ViceHook-LICENSE.txt','ViceHook-NOTICE.md','ViceHook.dll')
$playerDirs = @('GDPlayer','GDPlayer/locales','GDPlayer/resources','GDPlayer/resources/app',
                'GDPlayer/resources/mod','GDPlayer/resources/mod/player')
$playerCore = @('GDRadio.exe','GDStudio.exe','LICENSE','LICENSES.chromium.html','chrome_100_percent.pak','chrome_200_percent.pak',
                'd3dcompiler_47.dll','dxcompiler.dll','electron_wer.dll','ffmpeg.dll','icudtl.dat','resources.pak',
                'snapshot_blob.bin','v8_context_snapshot.bin','version','vk_swiftshader.dll',
                'vk_swiftshader_icd.json','vulkan-1.dll')
$settingsFiles = @('resources/mod/player/customize.cjs','resources/mod/player/settings-preload.cjs',
                   'resources/mod/player/settings.html','resources/mod/player/settings.css',
                   'resources/mod/player/settings.js','resources/mod/player/default.png')
$upstream = @{
    'SourceHanSansSC-Medium.otf' = '1df61d31687d04fd2f928a3bb6ca6cd61f0e988cc267cf317f32406edbb49f70'
    'SourceHanSans-LICENSE.txt' = 'fcac737e761ec63dbfbdce11030a1780161920d80315edba9c8beff1c2bac5a2'
    'ViceHook.dll' = 'f5eb35aa9129bcfc2d0f89075ed2a00321270aec248fcb8d2fef77f749b9cbd8'
    'ViceWaveStandalone.asi' = 'f188c705c11e30c9b26d99624217944caf941eb5e70aafd5f779647561c641f5'
    'ViceHook-LICENSE.txt' = 'fe15bbb2017be99571f485bf0c811f8aab5ea858ab18d776c45d077245838cfb'
    'ViceHook-NOTICE.md' = 'eac821ca888feb915e592d3d66dcc4981b19341f49ff95230de68018acdee4ea'
    'ViceWave-LICENSE.txt' = '230184f60bae2feaf244f10a8bac053c8ff33a183bcc365b4d8b876d2b7f4809'
    'ViceWave-NOTICES.txt' = 'd143874b61f6e83fb018638bdcfaab64b70b850578c975a04d8295fde33dd8fe'
}
function Get-Digest([string]$Path) {
    if ([IO.File]::Exists($Path)) {
        return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
    }
    return ''
}
function Assert-PlainPath([string]$Path, [bool]$Directory = $false) {
    if (Test-Path -LiteralPath $Path) {
        $item = Get-Item -LiteralPath $Path -Force
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or ($item.PSIsContainer -ne $Directory)) {
            throw "路径类型不符或包含链接，请检查 $Path"
        }
    }
}

# Match only local files in the packaged Electron layout. Do not let names
# from either manifest select arbitrary files on install or on recovery.
function Test-PlayerFile([string]$Name) {
    if (!$Name.StartsWith('GDPlayer/',[StringComparison]::Ordinal)) { return $false }
    $rel = $Name.Substring(9)
    if ($rel -cin $playerCore -or $rel -cin $settingsFiles) { return $true }
    if ($rel -match '/(con|prn|aux|nul|com[1-9]|lpt[1-9])\.') { return $false }
    $rel -cmatch '^(locales/[A-Za-z0-9-]+\.pak|resources/(app|mod/player)/[A-Za-z0-9_-]+\.(js|cjs|json))\z'
}

function Read-PlayerPackage {
    $payload = @{}
    $mod = [IO.DirectoryInfo]::new($PSScriptRoot)
    if ($mod.Name -ne 'mod' -or $mod.Parent.Name -ne 'resources' -or $mod.Parent.Parent.Name -ne 'runtime') {
        return $payload
    }
    $runtime = $mod.Parent.Parent.FullName
    $sums = Join-Path $runtime 'SHA256SUMS.txt'
    Assert-PlainPath $runtime $true
    foreach ($dir in $playerDirs) {
        if ($dir -ne 'GDPlayer') { Assert-PlainPath (Join-Path $runtime $dir.Substring(9)) $true }
    }
    Assert-PlainPath $sums
    if (![IO.File]::Exists($sums)) { throw '缺少播放器 SHA256SUMS.txt，请完整解压安装包。' }
    foreach ($line in [IO.File]::ReadAllLines($sums,$utf8)) {
        if ($line -cnotmatch '^([a-fA-F0-9]{64})  (.+)$') { throw '播放器校验清单格式错误。' }
        $hash = $Matches[1]
        $file = $Matches[2]
        if (!$file.StartsWith('runtime/')) { continue }
        $rel = $file.Substring(8)
        if ($rel.StartsWith('resources/mod/') -and !$rel.StartsWith('resources/mod/player/')) { continue }
        $name = 'GDPlayer/' + $rel
        if (!(Test-PlayerFile $name) -or $payload.ContainsKey($name)) { throw "播放器文件名无效或重复。$rel" }
        $from = Join-Path $runtime $rel
        Assert-PlainPath $from
        if ((Get-Digest $from) -ne $hash) { throw "播放器文件缺失或校验失败。$rel" }
        $payload[$name] = @{source=$from; hash=$hash}
    }
    $required = $playerCore + $settingsFiles + @('locales/en-US.pak','resources/app/package.json','resources/app/main.cjs',
        'resources/mod/player/main.cjs','resources/mod/player/metadata.js','resources/mod/player/page.cjs',
        'resources/mod/player/bridge.cjs','resources/mod/player/install.cjs','resources/mod/player/station.cjs',
        'resources/mod/player/phone-page.js','resources/mod/player/resume-page.js','resources/mod/player/phone.cjs')
    foreach ($file in $required) {
        if (!$payload.ContainsKey('GDPlayer/' + $file)) { throw "播放器校验清单缺少 $file。" }
    }
    return $payload
}

function Remove-EmptyPlayerDirs([string[]]$Owned) {
    for ($i=$playerDirs.Length-1; $i -ge 0; $i--) {
        $name = $playerDirs[$i]
        if ($name -notin $Owned) { continue }
        $path = Join-Path $root $name
        Assert-PlainPath $path $true
        if ([IO.Directory]::Exists($path) -and ![IO.Directory]::GetFileSystemEntries($path).Length) {
            [IO.Directory]::Delete($path)
        }
    }
}

function Read-Config([string]$Path) {
    if (![IO.File]::Exists($Path)) { return }
    try { [IO.File]::ReadAllText($Path,$utf8) | ConvertFrom-Json }
    catch { Write-Warning "无法读取启动器配置 $Path" }
}

function Get-LocalDir([string]$Path) {
    if (!$Path) { return }
    $Path = [Environment]::ExpandEnvironmentVariables($Path.Trim().Trim('"'))
    if (![IO.Path]::IsPathRooted($Path) -or $Path -match '^[\\/]{2}' -or ![IO.Directory]::Exists($Path)) { return }
    $dir = [IO.DirectoryInfo]::new($Path)
    if ($dir.Parent) { $dir.FullName.TrimEnd([IO.Path]::DirectorySeparatorChar) }
}

function Get-VodkaDir([string]$Path) {
    if ($Path -and ([IO.File]::Exists((Join-Path $Path 'vodka.exe')) -or
                    [IO.Directory]::Exists((Join-Path $Path 'mods')))) { Join-Path $Path 'mods' }
}

# See ViceHook 0.34.0 installer/install.ps1, Add-Order and Add-AmericasLauncher.
# The extra folder is passed via LARP_MODS_DIR. Keep one hook and its ASIs together.
function Find-Vodka {
    $configured = $null
    $runners = @()
    if ($env:APPDATA) {
        $cfg = Read-Config (Join-Path $env:APPDATA 'app.skuza.vodka/launcher-config.json')
        $configured = Get-LocalDir $cfg.paths.modsDir
    }
    $shared = Get-LocalDir $env:LARP_MODS_DIR
    if ($env:LOCALAPPDATA) {
        $runners += Get-VodkaDir (Join-Path $env:LOCALAPPDATA 'VODKA')
        $americas = Join-Path $env:LOCALAPPDATA 'AmericasLauncher'
        $cfg = Read-Config (Join-Path $americas 'config.json')
        $runners += Get-VodkaDir (Get-LocalDir $cfg.VodkaInstallDir)
        foreach ($base in $americas, (Get-LocalDir $cfg.CustomRunnersDir)) {
            if ($base) {
                $build = Join-Path $base 'sources/vodka/target/release'
                if ([IO.File]::Exists((Join-Path $build 'vodka.exe'))) { $runners += Join-Path $build 'mods' }
            }
        }
    }
    $paths = @(@($configured,$shared) + $runners | Where-Object { $_ } | Sort-Object -Unique)
    $script:related = $paths
    $installed = @($paths | Where-Object { [IO.Directory]::Exists((Join-Path $_ $backupName)) })
    if ($installed.Count -eq 1) { return $installed[0] }
    if ($installed.Count -gt 1 -or $Uninstall -or $Mode -eq 'Update') { return }
    $hasHook = @($paths | Where-Object { [IO.File]::Exists((Join-Path $_ 'ViceHook.dll')) -or
                                        [IO.File]::Exists((Join-Path $_ 'ViceMenu.ini')) })
    if ($hasHook.Count -eq 1) { return $hasHook[0] }
    if ($hasHook.Count -gt 1) { return }
    if ($configured) { return $configured }
    if ($shared) { return $shared }
    if ($paths.Count -eq 1) { return $paths[0] }
}

function Resolve-Target([string]$Path) {
    $Path = [Environment]::ExpandEnvironmentVariables($Path.Trim().Trim('"').Trim("'"))
    if (!$Path -or $Path -match '^[\\/]{2}') { return }
    $Path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
    if ([IO.File]::Exists($Path)) {
        if ([IO.Path]::GetFileName($Path) -ne 'vodka.exe') { return }
        $Path = [IO.Path]::GetDirectoryName($Path)
    }
    if ([IO.File]::Exists((Join-Path $Path 'vodka.exe')) -or
        ([IO.DirectoryInfo]::new($Path).Name -eq 'VODKA' -and [IO.Directory]::Exists((Join-Path $Path 'mods')))) {
        $Path = Join-Path $Path 'mods'
    }
    $folder = [IO.DirectoryInfo]::new($Path)
    if (!$folder.Parent -or (!$folder.Exists -and ($Uninstall -or $folder.Name -ne 'mods' -or !$folder.Parent.Exists))) { return }
    if ($Uninstall -and ![IO.Directory]::Exists((Join-Path $folder.FullName $backupName))) { return }
    $folder.FullName.TrimEnd([IO.Path]::DirectorySeparatorChar)
}

function Assert-Compatible {
    foreach ($dir in $related) {
        $parent = [IO.Path]::GetDirectoryName($dir)
        if ([IO.File]::Exists((Join-Path $dir 'vise_core.dll')) -or
            [IO.File]::Exists((Join-Path $parent 'vise_core.dll'))) {
            throw "检测到 VISE 自带的加载器。请选用独立的 VODKA 目录。$dir"
        }
        if (![IO.Directory]::Exists($dir)) { continue }
        foreach ($file in (Get-ChildItem -LiteralPath $dir -Force -File)) {
            if ($file.Name -match '^(ViceHook\.dll|ViceWaveStandalone\.asi|GDRadio\.asi)\.(disabled|off)$') {
                throw "有模组被停用，请先在 VODKA 中确认启用状态。$($file.FullName)"
            }
            if ($file.Name -match '^ViceWave.*\.(asi|dll)$' -and $file.Name -ne 'ViceWaveStandalone.asi') {
                throw "检测到另一版 ViceWave。请先在 VODKA 中停用冲突项。$($file.FullName)"
            }
            if ($file.Name -match 'radio.*\.asi$' -and $file.Name -ne 'GDRadio.asi') {
                Write-Warning "另有电台模组，若选台异常请检查 $($file.FullName)"
            }
        }
    }
}

# v5 adds the phone icon after the existing mod files. Older backups use
# positional indexes, so reconstruct their original order before migrating.
function Read-Installation {
    if (![IO.Directory]::Exists($backup)) { return }
    $manifest = Join-Path $backup 'install.json'
    Assert-PlainPath $manifest
    if (![IO.File]::Exists($manifest)) { throw "备份目录内缺少安装记录。$backup" }
    $s = [IO.File]::ReadAllText($manifest,$utf8) | ConvertFrom-Json
    if ($s.version -isnot [int] -and $s.version -isnot [long]) { throw '安装记录版本无效，请保留备份目录。' }
    $names = $gdFiles
    if ($s.version -eq 1 -and $s.files.Count -in @(2,6)) {
        if ($s.files.Count -eq 6) { $names += $waveFiles[0..3] }
    } elseif ($s.version -in @(2,3,4,5) -and $s.addedHook -is [bool] -and $s.mix -is [bool]) {
        if ($s.mix) { $names += $waveFiles }
        if ($s.version -ge 3 -and $s.mix) { $names += $fontFiles }
        if ($s.addedHook) { $names += $hookFiles }
        if ($s.version -eq 5) { $names += $appLogo }
    } else { throw '安装记录版本无效，请保留备份目录。' }
    $owned = @()
    if ($s.version -ge 4) {
        # Only a development checkout may omit the installed player.
        if (!$s.mix -or $s.playerFiles -isnot [array] -or $s.createdDirs -isnot [array] -or
            (($s.version -eq 4 -or $s.playerFiles.Count) -and 'GDPlayer/GDRadio.exe' -cnotin $s.playerFiles) -or
            ($s.version -eq 5 -and $s.playerFiles.Count -and 'GDPlayer/GDStudio.exe' -cnotin $s.playerFiles) -or
            (!$s.playerFiles.Count -and $s.createdDirs.Count)) { throw '播放器安装记录不完整。' }
        foreach ($name in $s.playerFiles) {
            if ($name -isnot [string] -or !(Test-PlayerFile $name) -or $name -in $names) {
                throw '播放器安装记录内有无效文件名。'
            }
            $names += $name
        }
        foreach ($dir in $s.createdDirs) {
            if ($dir -isnot [string] -or $dir -cnotin $playerDirs) { throw '播放器安装记录内有无效目录。' }
            $owned += $dir
        }
    }
    if ($s.newStation -isnot [bool] -or $names.Count -ne $s.files.Count) { throw '安装记录不完整。' }
    $records = @{}
    $expected = @('install.json')
    for ($i=0; $i -lt $names.Count; $i++) {
        $name = $names[$i]
        $file = $s.files[$i]
        $bak = Join-Path $backup "$i.bak"
        Assert-PlainPath $bak
        Assert-PlainPath (Join-Path $root $name)
        if ($file.after -isnot [string] -or $file.after -notmatch '^[0-9a-f]{64}$' -or
            $file.before -isnot [string] -or ($file.before -ne '' -and $file.before -notmatch '^[0-9a-f]{64}$') -or
            (Get-Digest $bak) -ne $file.before) { throw "备份校验失败，未改动文件。$bak" }
        if ($file.before) { $expected += "$i.bak" }
        $records[$name] = @{before=$file.before; after=$file.after; bak=$bak}
    }
    foreach ($entry in [IO.Directory]::GetFileSystemEntries($backup)) {
        if ([IO.Path]::GetFileName($entry) -cnotin $expected) { throw "备份目录内有其他文件，请先移出。$entry" }
    }
    @{names=$names; records=$records; newStation=$s.newStation; version=$s.version; productVersion=$s.productVersion; createdDirs=$owned}
}

# The manifest number describes its layout, not the GD Radio release.
# 2.0 / 2.0.1 emitted format 3. The bundled player in 2.1 introduced format 4.
function Assert-InstallMode {
    if (!$old) {
        if ($Mode -eq 'Update') { throw '此目录没有 GD Radio 安装记录。请选择原安装目录，或返回选择“首次安装”。' }
        if ([IO.File]::Exists((Join-Path $root 'GDRadio.asi'))) {
            throw '检测到没有安装记录的 GDRadio.asi。请先用旧版卸载或备份移出旧文件，再选择“首次安装”。'
        }
        return
    }
    if ($old.version -lt 3) { throw '仅支持从 GD Radio 2.0 及以上版本更新。请先卸载旧版，再选择“首次安装”。' }
    if (!$old.records['ViceWave.ini']) { throw '安装记录与原生混音版不符，请保留备份目录。' }
    if ($null -ne $old.productVersion) {
        $release = $null
        if ($old.productVersion -isnot [string] -or ![version]::TryParse($old.productVersion,[ref]$release)) {
            throw '无法识别已安装的 GD Radio 版本，请保留备份目录。'
        }
        if ($release -lt [version]'2.0') { throw '仅支持从 GD Radio 2.0 及以上版本更新。请先卸载旧版，再选择“首次安装”。' }
        if ($release -gt [version]$productVersion) { throw "已安装更新的 GD Radio $release，无法降级到 $productVersion。" }
    }
    if ($Mode -eq 'Install') { throw '此目录已安装 GD Radio，请返回选择“更新已有版本”。' }
}

function Test-SharedHook {
    if (!$old.records['ViceHook.dll']) { return $false }
    if ((Get-Digest $hookPath) -ne $upstream['ViceHook.dll']) { return $true }
    foreach ($name in $old.names) {
        if ($name -like '*.asi' -and $old.records[$name].before) { return $true }
    }
    foreach ($item in (Get-ChildItem -LiteralPath $root -Force -File)) {
        if ($item.Name -match '\.asi(\.disabled|\.off)?$' -and $item.Name -notin $old.names) { return $true }
    }
    return $false
}

function Copy-Checked([string]$From, [string]$To, [string]$Hash) {
    [IO.File]::Copy($From,$To)
    if ((Get-Digest $To) -ne $Hash) { throw "复制校验失败。$To" }
}

function Update-Radio {
    $hookPath = Join-Path $root 'ViceHook.dll'
    Assert-PlainPath $hookPath
    $hook = Get-Digest $hookPath
    foreach ($dir in $playerDirs) { Assert-PlainPath (Join-Path $root $dir) $true }
    $old = Read-Installation
    if (!$Uninstall) { Assert-InstallMode }
    if (!$old) {
        if ($Uninstall) { throw '找不到 GD Radio 安装记录。' }
        $old = @{version=0; records=@{}; names=@(); createdDirs=@()}
    }
    $payload = @{}
    $format = 5
    $newStation = ![IO.Directory]::Exists($stationDir)
    if ($old.records['ViceWave.ini']) { $newStation = $old.newStation }
    $addHook = !$hook -or [bool]$old.records['ViceHook.dll']
    $keepHook = $false
    if ($Uninstall) {
        $names = $old.names
        $keepHook = Test-SharedHook
        if ($keepHook) { Write-Host '保留共享或已变更的 ViceHook 和许可文件。' }
    } else {
        Assert-Compatible
        $names = $gdFiles + $waveFiles + $fontFiles
        if ($addHook) { $names += $hookFiles }
        $names += $appLogo
        $payload = Read-PlayerPackage
        if (!$payload.Count -and $old.records['GDPlayer/GDRadio.exe']) {
            throw '请用完整安装包更新游戏内播放器。'
        }
        $playerFiles = @($payload.Keys | Sort-Object)
        $names += $playerFiles
        if ($hook -and $hook -ne $upstream['ViceHook.dll']) {
            # VISE also ships a DLL named ViceHook that advertises vise_compat exports.
            # Read the marker as data only. Never load a prospective runtime.
            if ([IO.FileInfo]::new($hookPath).Length -lt 32MB -and
                [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($hookPath)).Contains('vise_compat')) {
                throw "发现 VISE 的 ViceHook.dll，请选择独立的 VODKA 目录。$hookPath"
            }
            $keepHook = $true
            Write-Warning '已有其他版本的 ViceHook.dll，保持原样。请确认支持 ViceHook 0.32.0 以上的接口。'
        }
    }

    $files = @()
    $changes = @()
    # A file dropped by a new release is restored just as on uninstall.
    $targets = $names + @($old.names | Where-Object { $_ -notin $names })
    for ($i=0; $i -lt $targets.Count; $i++) {
        $name = $targets[$i]
        $entry = $old.records[$name]
        $dest = Join-Path $root $name
        Assert-PlainPath $dest
        $current = Get-Digest $dest
        $before = $current
        $original = $dest
        if ($entry) { $before = $entry.before; $original = $entry.bak }
        if ($Uninstall -or $i -ge $names.Count) {
            $from = $original
            $target = $before
        } elseif ($payload.ContainsKey($name)) {
            $from = $payload[$name].source
            $target = $payload[$name].hash
            $files += @{before=$before; after=$target}
        } else {
            $from = Join-Path $source $name
            Assert-PlainPath $from
            $target = Get-Digest $from
            if (!$target -or !([IO.FileInfo]::new($from).Length) -or
                ($upstream.ContainsKey($name) -and $target -ne $upstream[$name])) {
                throw "随包文件缺失或校验失败，请重新完整解压。$name"
            }
            $files += @{before=$before; after=$target}
        }
        if (($keepHook -and $name -in $hookFiles) -or $current -eq $target) { continue }
        # Personalization writes these three files after installation. Keep the
        # shipped hash as the baseline so uninstall can save edits and restore backups.
        if (!$Uninstall -and $entry -and $current -and $current -ne $entry.after -and
            $name -in @("$station/station.ini","$station/logo.png",$appLogo)) { continue }
        # Keep edited current-format settings across restarts and package upgrades.
        if (!$Uninstall -and $entry -and $current -and $name -like '*.ini' -and
            $current -ne $entry.after) {
            $settings = [IO.File]::ReadAllText($dest,$utf8)
            if ($settings -notmatch '(?im)^\s*(LiteMode\s*=\s*1|CheckPower\s*=\s*-1|RouteApp\s*=\s*(msedge|chrome)\.exe)\s*$') {
                continue
            }
        }
        $save = $entry -and $current -and $current -ne $entry.after -and $current -ne $entry.before
        $changes += @{index=$i; dest=$dest; current=$current; from=$from; target=$target; save=$save}
    }

    if (!$Uninstall -and !$changes.Count -and $old.version -eq $format -and
        $old.productVersion -eq $productVersion -and $old.names.Count -eq $names.Count) { return }
    if (Get-Process -Name vodka,game_scarlett_master -ErrorAction SilentlyContinue) {
        throw '需要更新文件，请先退出游戏再试。'
    }

    # Stage inert copies on the target volume. Upgrades preserve the original
    # pre-install baseline and can roll back to the previous working installation.
    $id = [Guid]::NewGuid().ToString('N')
    $stage = Join-Path $root ".GDRadio-$id.tmp"
    $next = Join-Path $stage 'next'
    $previous = Join-Path $stage 'previous'
    $madeStation = $false
    $missingDirs = @()
    $createdDirs = @()
    if ($payload.Count) {
        $missingDirs = @($playerDirs | Where-Object { ![IO.Directory]::Exists((Join-Path $root $_)) })
    }
    $movedOld = $false
    $cleanup = $true
    [void][IO.Directory]::CreateDirectory($next)
    try {
        if (!$Uninstall) {
            for ($i=0; $i -lt $names.Count; $i++) {
                if (!$files[$i].before) { continue }
                $entry = $old.records[$names[$i]]
                $original = if ($entry) { $entry.bak } else { Join-Path $root $names[$i] }
                Copy-Checked $original (Join-Path $next "$i.bak") $files[$i].before
            }
            $state = @{version=$format; productVersion=$productVersion; mix=$true; addedHook=$addHook; files=$files; newStation=$newStation}
            $state.playerFiles = $playerFiles
            $state.createdDirs = @($old.createdDirs + $missingDirs | Select-Object -Unique)
            [IO.File]::WriteAllText((Join-Path $next 'install.json'),($state | ConvertTo-Json -Depth 4),$utf8)
        }
        foreach ($change in $changes) {
            $i = $change.index
            $change.tmp = Join-Path $stage "$i.new"
            $change.prev = Join-Path $stage "$i.old"
            if ($change.save) { $change.prev = "$($change.dest).$($id.Substring(0,8)).saved" }
            if ($change.target) { Copy-Checked $change.from $change.tmp $change.target }
        }
        try {
            foreach ($dir in $missingDirs) {
                $path = Join-Path $root $dir
                [void][IO.Directory]::CreateDirectory($path)
                $createdDirs += $dir
            }
            foreach ($dir in $playerDirs) { Assert-PlainPath (Join-Path $root $dir) $true }
            foreach ($change in $changes) {
                $dest = $change.dest
                if ((Get-Digest $dest) -ne $change.current) { throw "文件正在被其他程序修改。$dest" }
                if ($change.current) {
                    [IO.File]::Move($dest,$change.prev)
                    $change.moved = $true
                }
                if ($change.target) {
                    if (![IO.Directory]::Exists($stationDir) -and [IO.Path]::GetDirectoryName($dest) -eq $stationDir) {
                        [void][IO.Directory]::CreateDirectory($stationDir)
                        $madeStation = $true
                    }
                    [IO.File]::Move($change.tmp,$dest)
                    $change.written = $true
                }
            }
            if ($old.version) { [IO.Directory]::Move($backup,$previous); $movedOld = $true }
            if (!$Uninstall) { [IO.Directory]::Move($next,$backup) }
        } catch {
            $cleanup = $false
            if ($movedOld) { [IO.Directory]::Move($previous,$backup) }
            foreach ($change in $changes) {
                if ($change.written) { [IO.File]::Delete($change.dest) }
                if ($change.moved) { [IO.File]::Move($change.prev,$change.dest) }
            }
            if ($madeStation) { [IO.Directory]::Delete($stationDir) }
            Remove-EmptyPlayerDirs $createdDirs
            $cleanup = $true
            throw
        }
    } finally {
        if ($cleanup) {
            try { [IO.Directory]::Delete($stage,$true) }
            catch { Write-Warning "临时目录未清理，请检查 $stage" }
        } else { Write-Warning "还原未完成，请保留临时备份目录 $stage" }
    }
    foreach ($change in $changes) {
        if ($change.save) { Write-Host "已保留此前的修改 $($change.prev)" }
    }
    if ($Uninstall -and $newStation -and $old.records['ViceWave.ini'] -and
        [IO.Directory]::Exists($stationDir) -and ![IO.Directory]::GetFileSystemEntries($stationDir).Length) {
        [IO.Directory]::Delete($stationDir)
    }
    if ($Uninstall) { Remove-EmptyPlayerDirs $old.createdDirs }
}

try {
    if ($Uninstall -and $Mode -ne 'Auto') { throw '卸载时请勿同时指定安装或更新。' }
    $source = Join-Path $PSScriptRoot 'mods'
    $related = @()
    if (!$ModsPath) { $ModsPath = Find-Vodka }
    if (!$ModsPath -and !$Ensure) {
        Write-Host '无法唯一确定 VODKA 的安装位置。'
        foreach ($candidate in $related) { Write-Host "  $candidate" }
        $ModsPath = Read-Host '请拖入 vodka.exe、所在目录或实际的 mods 目录，然后按回车'
        $related = @()
    }
    $root = Resolve-Target $ModsPath
    if (!$root) {
        Write-Host '请选择 VODKA 所在目录或实际使用的 mods 目录。'
        exit 2
    }
    if ($root -eq $PSScriptRoot -or $root -eq $source -or
        $root.StartsWith($source + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
        throw '请选择 VODKA 的 mods 目录，请勿选择整合包本身。'
    }
    if (!$related.Count) { $related = @($root) }
    $backup = Join-Path $root $backupName
    $stationDir = Join-Path $root $station
    Assert-PlainPath $root $true
    Assert-PlainPath $backup $true
    Assert-PlainPath $stationDir $true
    Update-Radio
    if ($Uninstall) { Write-Host "GD Radio 已卸载，已还原原有文件。$root" }
    else { Write-Host "GD Radio 原生混音已就绪。$root" }
    if ($Ensure) { Write-Output ('GDROOT=' + [Convert]::ToBase64String($utf8.GetBytes($root))) }
    exit 0
} catch {
    Write-Host "操作失败。$($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
