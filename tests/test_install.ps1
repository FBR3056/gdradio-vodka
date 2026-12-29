#requires -Version 5.1
# Offline. DLLs and ASIs are only copied and hashed. No game or browser runs.
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$lab = Join-Path ([IO.Path]::GetTempPath()) ('gdtest-' + [Guid]::NewGuid().ToString('N'))
$package = Join-Path $lab 'resources/mod'
$setup = Join-Path $package 'Setup.ps1'
$source = Join-Path $package 'mods'
$mods = Join-Path $lab '本地 [story mode]'
$ini = Join-Path $mods 'GDRadio.ini'
$hook = Join-Path $mods 'ViceHook.dll'
$wave = Join-Path $mods 'ViceWaveStandalone.asi'
$station = Join-Path $mods 'ViceWaveStation'
$logo = Join-Path $station 'logo.png'
$appLogo = Join-Path $station 'app.png'
$stationIni = Join-Path $station 'station.ini'
$backup = Join-Path $mods '.GDRadio-backup-v1'
$manifest = Join-Path $backup 'install.json'
$oldEnv = @($env:APPDATA,$env:LOCALAPPDATA,$env:LARP_MODS_DIR)
$baseFiles = @('GDRadio.asi','GDRadio.ini')
$waveFiles = @('ViceWave.ini','ViceWaveStation/station.ini','ViceWaveStation/logo.png','ViceWaveStandalone.asi',
               'ViceWave-LICENSE.txt','ViceWave-NOTICES.txt')
$hookFiles = @('ViceHook-LICENSE.txt','ViceHook-NOTICE.md','ViceHook.dll')
$fontFiles = @('SourceHanSansSC-Medium.otf','SourceHanSans-LICENSE.txt')
$script:cases = 0

function Check([bool]$Ok,[string]$Why) { if (!$Ok) { throw "Failed $Why" } }
function Make-Dir([string]$Path) { [void][IO.Directory]::CreateDirectory($Path) }
function Put([string]$Path,[string]$Value) {
    Make-Dir ([IO.Path]::GetDirectoryName($Path))
    [IO.File]::WriteAllText($Path,$Value)
}
function Read-Text([string]$Path) { [IO.File]::ReadAllText($Path) }
function Digest([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash }
function Write-PlayerManifest {
    $lines = foreach ($rel in $runtimeFiles) {
        (Digest (Join-Path $runtime $rel)) + '  runtime/' + $rel
    }
    Put $sums ($lines -join [Environment]::NewLine)
}
function Check-Copy([string]$Name,[string]$Dir=$mods) {
    Check ((Digest (Join-Path $source $Name)) -eq (Digest (Join-Path $Dir $Name))) "bundled $Name"
}
function Check-Empty([string]$Dir=$mods) {
    Check ([IO.Directory]::GetFileSystemEntries($Dir).Length -eq 0) "expected empty $Dir"
}
function Run-Setup([int]$Code=0,[string]$Path=$mods,[string]$Target=$Path,[switch]$Remove,
                   [switch]$Manual,[string]$Expect='',[string]$Mode='Auto') {
    $options = @{Uninstall=[bool]$Remove; Ensure=!$Manual; Mode=$Mode}
    if ($Path) { $options.ModsPath = $Path }
    $messages = @(& $setup @options 3>&1 6>&1)
    $result = $LASTEXITCODE
    $text = $messages -join ' | '
    Check ($result -eq $Code) "expected $Code got $result for $Path / $Remove. $text"
    if ($Expect) { Check ($text -match $Expect) "expected output '$Expect'. $text" }
    if (!$Manual -and !$Code) {
        $marker = 'GDROOT=' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Target))
        Check ("$($messages[-1])" -ceq $marker) "expected $marker. $text"
    }
    $script:cases++
}
function Make-Legacy([int]$Version,[bool]$Mix,[bool]$Owned) {
    $names = $baseFiles
    if ($Mix) {
        if ($Version -eq 1) { $names += $waveFiles[0..3] }
        else { $names += $waveFiles }
    }
    if ($Owned) { $names += $hookFiles }
    $files = @()
    for ($i=0; $i -lt $names.Count; $i++) {
        $path = Join-Path $mods $names[$i]
        if ($names[$i] -in $hookFiles) {
            [IO.File]::Copy((Join-Path $source $names[$i]),$path)
        } elseif ($i -eq 1) { Put $path 'LiteMode=1' }
        elseif ($i -eq 2) { Put $path 'RouteApp=msedge.exe' }
        else { Put $path ('old version ' + $names[$i]) }
        $before = ''
        if ($i -eq 1) {
            $bak = Join-Path $backup "$i.bak"
            Put $bak 'original settings'
            $before = Digest $bak
        }
        $files += @{before=$before; after=(Digest $path)}
    }
    $state = @{version=$Version; files=$files; newStation=$true}
    if ($Version -eq 2) { $state.mix=$Mix; $state.addedHook=$Owned }
    Put $manifest ($state | ConvertTo-Json -Depth 4)
}

Make-Dir $mods
Make-Dir $package
try {
    $env:APPDATA = Join-Path $lab 'Roaming'
    $env:LOCALAPPDATA = Join-Path $lab 'Local'
    $env:LARP_MODS_DIR = $null
    Copy-Item -LiteralPath (Join-Path $project 'Setup.ps1') -Destination $setup
    Copy-Item -LiteralPath (Join-Path $project 'mods') -Destination $source -Recurse

    Run-Setup 2 ''
    Run-Setup 2 (Join-Path $lab 'missing')
    Run-Setup 1 $source
    Run-Setup 1 $package
    Put (Join-Path $source 'not-shipped.asi') 'never copied'
    Run-Setup 1 -Mode Update -Expect '没有 GD Radio 安装记录'
    Check-Empty
    $asi = Join-Path $mods 'GDRadio.asi'
    Put $asi 'untracked'
    Run-Setup 1 -Mode Install -Expect '没有安装记录'
    Run-Setup 1 -Expect '没有安装记录'
    Check ((Read-Text $asi) -eq 'untracked') 'untracked ASI untouched'
    [IO.File]::Delete($asi)
    Run-Setup -Manual -Mode Install
    foreach ($name in ($baseFiles + $waveFiles + $fontFiles + $hookFiles + 'ViceWaveStation/app.png')) { Check-Copy $name }
    Check (![IO.File]::Exists((Join-Path $mods 'not-shipped.asi'))) 'explicit payload only'
    Check ((Read-Text (Join-Path $mods 'ViceWave.ini')) -match '(?m)^GameMixer=1\s*$') 'native mixer'
    $vw = Join-Path $mods 'ViceWave.ini'
    Check ((Read-Text $vw) -match '(?m)^RouteApp=GDRadio\.exe\s*$') 'GD app only'
    Check ((Read-Text $ini) -notmatch '(?m)^(LiteMode=|CheckPower=-1)') 'no legacy mode'
    $stamp = [IO.File]::GetLastWriteTimeUtc($manifest)
    $installed = Read-Text $manifest
    Check (($installed | ConvertFrom-Json).productVersion -eq '2.3.0') 'release version recorded'
    Run-Setup 1 -Mode Install -Expect '已安装 GD Radio'
    Run-Setup 1 -Remove -Mode Update -Expect '卸载'
    Run-Setup -Mode Update
    Run-Setup
    Check ([IO.File]::GetLastWriteTimeUtc($manifest) -eq $stamp) 'unchanged launch leaves install record untouched'
    foreach ($bad in '9.0.0','1.9.9','corrupt') {
        $badRecord = $installed.Replace('2.3.0',$bad)
        Put $manifest $badRecord
        Run-Setup 1 -Mode Update
        Run-Setup 1
        Check ((Read-Text $manifest) -eq $badRecord) 'unsupported release untouched'
    }
    Put $manifest $installed
    Put $ini 'edited after install'
    $volume = (Read-Text $vw) -replace '(?m)^RadioVolume=-?\d+','RadioVolume=13'
    Put $vw $volume
    $writeTime = [IO.File]::GetLastWriteTimeUtc($vw)
    Run-Setup -Mode Update
    Run-Setup -Manual
    Check ((Read-Text $ini) -eq 'edited after install') 'auto launch leaves settings untouched'
    Check ((Read-Text $vw) -eq $volume -and [IO.File]::GetLastWriteTimeUtc($vw) -eq $writeTime) 'edited mixer retained'
    [IO.File]::Copy((Join-Path $source 'ViceWave.ini'),$vw,$true)
    [IO.File]::Delete($wave)
    Run-Setup
    Check-Copy 'ViceWaveStandalone.asi'
    Run-Setup -Remove -Manual
    $saved = @(Get-ChildItem -LiteralPath $mods -Filter 'GDRadio.ini.*.saved')
    Check ($saved.Count -eq 1 -and (Read-Text $saved[0].FullName) -eq 'edited after install') 'edited copy retained'
    [IO.File]::Delete($saved[0].FullName)
    Check-Empty

    Put $hook 'vise_compat_test'
    Run-Setup 1 -Expect 'VISE'
    Check ((Read-Text $hook) -eq 'vise_compat_test') 'VISE runtime left alone'
    [IO.File]::Delete($hook)
    Check-Empty
    foreach ($name in @('ViceHook.dll.off','ViceWaveStandalone.asi.disabled','GDRadio.asi.off','vise_core.dll','ViceWaveVISE.asi')) {
        $file = Join-Path $mods $name
        Put $file 'preserve'
        Run-Setup 1
        Check ((Read-Text $file) -eq 'preserve') "preserve $name"
        [IO.File]::Delete($file)
        Check-Empty
    }
    foreach ($name in @('ViceHook.dll','ViceWaveStandalone.asi','SourceHanSansSC-Medium.otf','SourceHanSans-LICENSE.txt')) {
        $file = Join-Path $source $name
        Put $file 'corrupted'
        Run-Setup 1
        Check-Empty
        [IO.File]::Copy((Join-Path (Join-Path $project 'mods') $name),$file,$true)
    }

    foreach ($version in 1,2) {
        foreach ($mix in $true,$false) {
            Make-Legacy $version $mix ($version -eq 2)
            $legacy = Read-Text $manifest
            foreach ($choice in 'Auto','Install','Update') {
                Run-Setup 1 -Mode $choice -Expect '仅支持从 GD Radio 2.0'
                Check ((Read-Text $manifest) -eq $legacy -and (Read-Text $ini) -eq 'LiteMode=1') "preserve v$version on $choice"
            }
            Run-Setup -Remove
            Check ((Read-Text $ini) -eq 'original settings') "v$version restores original"
            [IO.File]::Delete($ini)
            Check-Empty

            Make-Legacy $version $mix $false
            Run-Setup -Remove
            Check ((Read-Text $ini) -eq 'original settings') "direct uninstall v$version"
            [IO.File]::Delete($ini)
            Check-Empty
        }
    }

    # Never trust records until every old backup has been checked.
    Make-Legacy 2 $true $true
    $bak = Join-Path $backup '1.bak'
    $oldIni = Read-Text $ini
    Put $bak 'corrupt backup'
    Run-Setup 1
    Run-Setup 1 -Remove
    Check ((Read-Text $ini) -eq $oldIni) 'backup damaged, prior install unchanged'
    Put $bak 'original settings'
    Put (Join-Path $backup 'foreign.bak') 'keep me'
    Run-Setup 1
    Check ((Read-Text (Join-Path $backup 'foreign.bak')) -eq 'keep me') 'unknown backup retained'
    [IO.File]::Delete((Join-Path $backup 'foreign.bak'))
    Put $ini 'legacy edit'
    Run-Setup 1 -Mode Update -Expect '仅支持从 GD Radio 2.0'
    Run-Setup -Remove
    $saved = @(Get-ChildItem -LiteralPath $mods -Filter 'GDRadio.ini.*.saved')
    Check ($saved.Count -eq 1 -and (Read-Text $saved[0].FullName) -eq 'legacy edit') 'legacy edits survive uninstall'
    [IO.File]::Delete($saved[0].FullName)
    [IO.File]::Delete($ini)
    Check-Empty

    # A user's DLL is never replaced or removed, even when it matches the bundle exactly.
    [IO.File]::Copy((Join-Path $source 'ViceHook.dll'),$hook)
    Run-Setup
    Run-Setup -Remove
    Check-Copy 'ViceHook.dll'
    Put $hook 'user runtime'
    $stamp = [IO.File]::GetLastWriteTimeUtc($hook)
    Put $ini 'prior settings'
    Put $wave 'prior ASI'
    Put $logo 'prior logo'
    Put $appLogo 'prior app'
    Put $stationIni 'Name=prior station'
    Run-Setup -Expect 'ViceHook'
    $edits = @{'logo.png'='my station logo'; 'app.png'='my app logo'; 'station.ini'="Name=海岸电台`nAppName=随身听"}
    foreach ($name in $edits.Keys) { Put (Join-Path $station $name) $edits[$name] }
    Run-Setup -Mode Update
    foreach ($name in $edits.Keys) {
        Check ((Read-Text (Join-Path $station $name)) -eq $edits[$name]) "preserve $name on repair"
    }
    Check ((Read-Text $hook) -eq 'user runtime' -and [IO.File]::GetLastWriteTimeUtc($hook) -eq $stamp) 'unknown runtime preserved'
    Run-Setup -Remove
    Check ((Read-Text $hook) -eq 'user runtime' -and (Read-Text $ini) -eq 'prior settings') 'user files restored'
    Check ((Read-Text $wave) -eq 'prior ASI' -and (Read-Text $logo) -eq 'prior logo') 'other mod restored'
    Check ((Read-Text $appLogo) -eq 'prior app' -and (Read-Text $stationIni) -eq 'Name=prior station') 'pre-install app and names restored'
    foreach ($name in $edits.Keys) {
        $saved = @(Get-ChildItem -LiteralPath $station -Filter "$name.*.saved")
        Check ($saved.Count -eq 1 -and (Read-Text $saved[0].FullName) -eq $edits[$name]) "saved personalization $name"
        [IO.File]::Delete($saved[0].FullName)
    }
    foreach ($file in $hook,$ini,$wave,$logo,$appLogo,$stationIni) { [IO.File]::Delete($file) }
    [IO.Directory]::Delete($station)
    Check-Empty
    Run-Setup
    $other = Join-Path $mods 'Other.asi'
    Put $other 'keep'
    Run-Setup -Remove
    Check-Copy 'ViceHook.dll'
    Check ((Read-Text $other) -eq 'keep' -and ![IO.File]::Exists($wave)) 'keep shared runtime'
    foreach ($file in $hookFiles) { [IO.File]::Delete((Join-Path $mods $file)) }
    [IO.File]::Delete($other)
    Check-Empty

    # Local VODKA, direct drops, launcher configuration and AmericasLauncher.
    $local = Join-Path $env:LOCALAPPDATA 'VODKA'
    $default = Join-Path $local 'mods'
    $exe = Join-Path $local 'vodka.exe'
    Put $exe 'fixture'
    Run-Setup 2 '' -Mode Update
    Check (![IO.Directory]::Exists($default)) 'update discovery cannot create mods'
    Run-Setup 0 '' $default -Mode Install
    Run-Setup 0 '' $default -Mode Update
    Check-Copy 'GDRadio.asi' $default
    Run-Setup 0 '' $default -Remove
    Check-Empty $default
    Run-Setup 0 $exe $default
    Run-Setup 0 $local $default -Remove
    Check-Empty $default
    Put (Join-Path $local 'vise_core.dll') 'conflict'
    Run-Setup 1 $exe
    Check-Empty $default
    [IO.File]::Delete((Join-Path $local 'vise_core.dll'))

    $env:LARP_MODS_DIR = $mods
    Run-Setup 0 '' $mods
    Check-Empty $default
    Run-Setup 0 '' $mods -Remove
    $extra = Join-Path $lab '配置的额外目录'
    Make-Dir $extra
    $cfg = Join-Path $env:APPDATA 'app.skuza.vodka/launcher-config.json'
    Put $cfg (@{paths=@{modsDir=$extra}} | ConvertTo-Json)
    Run-Setup 0 '' $extra
    Check-Empty $mods
    Check-Empty $default
    Run-Setup 0 '' $extra -Remove
    [IO.File]::Copy((Join-Path $source 'ViceHook.dll'),(Join-Path $default 'ViceHook.dll'))
    Run-Setup 0 '' $default
    Check-Empty $extra
    Run-Setup 0 '' $default -Remove
    [IO.File]::Delete((Join-Path $default 'ViceHook.dll'))
    [IO.File]::Delete($cfg)
    $env:LARP_MODS_DIR = $null

    $custom = Join-Path $lab 'custom'
    $release = Join-Path $custom 'sources/vodka/target/release'
    Put (Join-Path $release 'vodka.exe') 'fixture'
    $americas = Join-Path $env:LOCALAPPDATA 'AmericasLauncher/config.json'
    Put $americas (@{CustomRunnersDir=$custom} | ConvertTo-Json)
    Run-Setup 2 ''
    Check-Empty $default
    [IO.Directory]::Delete($local,$true)
    Run-Setup 0 '' (Join-Path $release 'mods')
    Run-Setup 0 '' (Join-Path $release 'mods') -Remove
    Put $americas (@{VodkaInstallDir=$release} | ConvertTo-Json)
    Run-Setup 0 '' (Join-Path $release 'mods')
    Run-Setup 0 '' (Join-Path $release 'mods') -Remove

    # Simulate the 2.0 (format 3) install before the bundled player or phone icon.
    Run-Setup
    $oldState = Read-Text $manifest | ConvertFrom-Json
    Check ($oldState.version -eq 5 -and !$oldState.playerFiles.Count) 'development install'
    $oldState.version=3
    $oldState.files = @($oldState.files[0..($oldState.files.Count - 2)])
    [IO.File]::Delete($appLogo)
    foreach ($field in 'productVersion','playerFiles','createdDirs') { $oldState.PSObject.Properties.Remove($field) }
    Put $manifest ($oldState | ConvertTo-Json -Depth 4)
    $runtime = Join-Path $lab '整合包/runtime'
    $package = Join-Path $runtime 'resources/mod'
    $setup = Join-Path $package 'Setup.ps1'
    $source = Join-Path $package 'mods'
    $sums = Join-Path $runtime 'SHA256SUMS.txt'
    $player = Join-Path $mods 'GDPlayer'
    $app = Join-Path $player 'GDRadio.exe'
    $entry = Join-Path $player 'resources/mod/player/main.cjs'
    $settingsFiles = @('GDStudio.exe','resources/mod/player/customize.cjs','resources/mod/player/settings.html',
                       'resources/mod/player/settings.css','resources/mod/player/settings.js',
                       'resources/mod/player/settings-preload.cjs','resources/mod/player/default.png')
    $runtimeFiles = $settingsFiles + @(
        'GDRadio.exe','LICENSE','LICENSES.chromium.html','chrome_100_percent.pak','chrome_200_percent.pak',
        'd3dcompiler_47.dll','dxcompiler.dll','electron_wer.dll','ffmpeg.dll','icudtl.dat','resources.pak',
        'snapshot_blob.bin','v8_context_snapshot.bin','version','vk_swiftshader.dll','vk_swiftshader_icd.json',
        'vulkan-1.dll','locales/en-US.pak','locales/zh-CN.pak','resources/app/package.json','resources/app/main.cjs',
        'resources/mod/player/main.cjs','resources/mod/player/metadata.js','resources/mod/player/page.cjs',
        'resources/mod/player/bridge.cjs','resources/mod/player/install.cjs','resources/mod/player/station.cjs',
        'resources/mod/player/phone-page.js','resources/mod/player/resume-page.js','resources/mod/player/phone.cjs','resources/mod/player/package.json',
        'resources/mod/player/old-module.js')
    foreach ($rel in $runtimeFiles) { Put (Join-Path $runtime $rel) "fixture $rel" }
    Copy-Item -LiteralPath (Join-Path $project 'Setup.ps1') -Destination $setup
    Copy-Item -LiteralPath (Join-Path $project 'mods') -Destination $source -Recurse
    $runtimeFiles += @('resources/mod/Setup.ps1','resources/mod/mods/GDRadio.asi')
    Run-Setup 1 -Expect 'SHA256SUMS'
    Write-PlayerManifest
    $legit = Read-Text $sums
    foreach ($missing in ($settingsFiles + 'resources/mod/player/resume-page.js')) {
        Put $sums (($legit -split '\r?\n' | Where-Object { !$_.EndsWith("  runtime/$missing") }) -join [Environment]::NewLine)
        Run-Setup 1 -Mode Update -Expect ([regex]::Escape($missing))
    }
    Put $sums ($legit + [Environment]::NewLine + ('a' * 64) + '  runtime/resources/mod/player/extra.html')
    Run-Setup 1 -Expect '文件名无效'
    Put $sums ($legit + [Environment]::NewLine + ('a' * 64) + '  runtime/resources/mod/player/../../outside.cjs')
    Run-Setup 1 -Expect '文件名无效'
    Put $sums $legit
    Put (Join-Path $runtime 'GDRadio.exe') 'corrupt'
    Run-Setup 1 -Expect '校验失败'
    Check (![IO.Directory]::Exists($player)) 'bad package cannot create the runtime'
    Put (Join-Path $runtime 'GDRadio.exe') 'fixture GDRadio.exe'
    Run-Setup -Mode Update
    Check ((Read-Text $manifest | ConvertFrom-Json).version -eq 5) 'upgrade format 3 to format 5'
    Check-Copy 'ViceWaveStation/app.png'
    foreach ($rel in $runtimeFiles) {
        $to = Join-Path $player $rel
        if ($rel -like 'resources/mod/*' -and $rel -notlike 'resources/mod/player/*') {
            Check (![IO.File]::Exists($to)) "excluded $rel"
        } else {
            Check ((Digest $to) -eq (Digest (Join-Path $runtime $rel))) "installed $rel"
        }
    }
    $stamp = [IO.File]::GetLastWriteTimeUtc($app)
    $installed = Read-Text $manifest
    Run-Setup
    Check ([IO.File]::GetLastWriteTimeUtc($app) -eq $stamp -and (Read-Text $manifest) -eq $installed) 'player unchanged'
    [IO.File]::Delete($entry)
    Run-Setup
    Check ([IO.File]::Exists($entry)) 'restore missing player file'
    $runtimeFiles = @($runtimeFiles | Where-Object { $_ -ne 'resources/mod/player/old-module.js' })
    Put (Join-Path $runtime 'resources/mod/player/main.cjs') 'new main'
    Write-PlayerManifest
    $oldState = Read-Text $manifest | ConvertFrom-Json
    # Format 4 in 2.2.0 had the player directly after the hook, with no app icon.
    $oldState.version=4
    $oldState.productVersion='2.2.0'
    $firstPlayer = $oldState.files.Count - $oldState.playerFiles.Count
    $oldFiles=@($oldState.files[0..($firstPlayer - 2)])
    $oldPlayer=@()
    for ($i=0; $i -lt $oldState.playerFiles.Count; $i++) {
        $rel = $oldState.playerFiles[$i]
        if ($rel.Substring(9) -in $settingsFiles) { [IO.File]::Delete((Join-Path $mods $rel)); continue }
        $oldFiles += $oldState.files[$firstPlayer + $i]
        $oldPlayer += $rel
    }
    $oldState.files=$oldFiles
    $oldState.playerFiles=$oldPlayer
    [IO.File]::Delete($appLogo)
    Put $logo 'former logo'
    Put $stationIni 'Name=Sunrise'
    Put $manifest ($oldState | ConvertTo-Json -Depth 4)
    Run-Setup -Mode Update
    Check ((Read-Text $entry) -eq 'new main') 'player updated'
    Check-Copy 'ViceWaveStation/app.png'
    Check ((Read-Text $logo) -eq 'former logo' -and (Read-Text $stationIni) -eq 'Name=Sunrise') 'upgrade keeps personal radio'
    foreach ($rel in $settingsFiles) { Check ([IO.File]::Exists((Join-Path $player $rel))) "v4 migration adds $rel" }
    [IO.File]::Copy((Join-Path $source 'ViceWaveStation/logo.png'),$logo,$true)
    [IO.File]::Copy((Join-Path $source 'ViceWaveStation/station.ini'),$stationIni,$true)
    [IO.File]::Delete($appLogo)
    Run-Setup -Mode Update
    Check-Copy 'ViceWaveStation/app.png'
    Check (![IO.File]::Exists((Join-Path $player 'resources/mod/player/old-module.js'))) 'obsolete module removed'
    $legit = Read-Text $manifest
    Put $manifest ($legit.Replace('GDPlayer/GDRadio.exe','GDPlayer/../outside.exe'))
    Run-Setup 1 -Remove
    Check ([IO.File]::Exists($app)) 'refuse malformed player record'
    Put $manifest $legit
    [IO.File]::Delete($sums)
    Run-Setup -Remove
    Check-Empty

    # Simulate a failed move on a later runtime file. Verify that both the
    # original ASI and all created subdirectories are rolled back.
    Write-PlayerManifest
    $originalSetup = Read-Text $setup
    $fail = '$change.written = $true' + [Environment]::NewLine +
            '                    if ($dest -like "*GDRadio.exe") { throw "test locked file" }'
    Put $setup ($originalSetup.Replace('$change.written = $true',$fail))
    Run-Setup 1 -Expect 'test locked file'
    Check-Empty
    Copy-Item -LiteralPath (Join-Path $project 'Setup.ps1') -Destination $setup -Force
    $customFile = Join-Path $player 'resources/mod/player/keep.txt'
    Put $customFile 'user file'
    Put $app 'user app'
    Run-Setup
    Put $entry 'local edit'
    Run-Setup -Remove
    Check ((Read-Text $app) -eq 'user app' -and (Read-Text $customFile) -eq 'user file') 'user player files restored'
    $saved = @(Get-ChildItem -LiteralPath (Split-Path $entry) -Filter 'main.cjs.*.saved')
    Check ($saved.Count -eq 1 -and (Read-Text $saved[0].FullName) -eq 'local edit') 'preserve edits on uninstall'
    Write-Host "PASS $script:cases offline installer cases"
} finally {
    $env:APPDATA,$env:LOCALAPPDATA,$env:LARP_MODS_DIR = $oldEnv
    [IO.Directory]::Delete($lab,$true)
}
