# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/e2e/windows/desktop.ps1
# Responsibility:   Performs desktop actions of the Windows acceptance scenarios inside the windows machine.
# Dependencies:     Windows PowerShell 5.1, UI Automation
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
# Skrypt wykonuje jedno działanie na pulpicie maszyny `windows`; okna wymagają sesji pulpitu (ssh --pulpit).
#   desktop.ps1 confirm -Seconds 600              zatwierdza okna „Danaco Too — potwierdzenie” (klucz bez Windows Hello)
#   desktop.ps1 show-text -Text "..." -Seconds 90  pokazuje okno z polem tekstowym w punkcie (80, 80) o wymiarach 640×240
#   desktop.ps1 windows                           okna procesu aplikacji jako JSON (nazwa, klasa, położenie, widoczność)
# Fokus, zaznaczenie i skrót pomocnika wysyła adapter wejściem VNC maszyny: Windows nie oddaje pierwszego planu procesowi
# uruchomionemu w tle, a wejście wstrzyknięte z takiego procesu nie przenosi fokusu.
param(
    [Parameter(Mandatory = $true)][string]$Action,
    [int]$Seconds = 600,
    [string]$Text = ''
)
$ErrorActionPreference = 'Stop'
$Process = 'danaco-too-windows'
$Journal = 'C:\praca\desktop.log'  # Dziennik zatwierdzeń i błędów działań pulpitu, czytany przy diagnozie przebiegu.

function Confirm-Dialogs {
    # Okno potwierdzenia ma tytuł „Danaco Too — potwierdzenie”. UI Automation znajduje przycisk „Tak” (identyfikator 6, IDYES),
    # a kliknięcie wysyła komunikat BM_CLICK do jego okna, bo proces w tle nie może przenieść fokusu na okno dialogowe,
    # a UI Automation w PowerShell 7 nie udostępnia dla tego przycisku wzorca Invoke.
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    Add-Type -Namespace TooE2E -Name Message -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);'
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $children = [System.Windows.Automation.TreeScope]::Children
    $all = [System.Windows.Automation.Condition]::TrueCondition
    $yes = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, '6')
    # Okno dialogowe (klasa #32770) jest w drzewie dzieckiem okna głównego aplikacji, a nie oknem najwyższego poziomu.
    $dialogs = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, '#32770')
    Add-Content -Path $Journal -Value "$(Get-Date -Format o) zatwierdzanie: start na $Seconds s"
    $end = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $end) {
        $ids = @(Get-Process $Process -ErrorAction SilentlyContinue | ForEach-Object Id)
        foreach ($w in $root.FindAll($children, $all)) {
            if ($ids -notcontains $w.Current.ProcessId) { continue }
            # Zakres Children pomija drzewo treści WebView2, którego przeszukiwanie co pół sekundy obciążałoby maszynę.
            foreach ($dialog in $w.FindAll([System.Windows.Automation.TreeScope]::Children, $dialogs)) {
                if ($dialog.Current.Name -notlike '*potwierdzenie') { continue }
                $button = $dialog.FindFirst([System.Windows.Automation.TreeScope]::Children, $yes)
                if (-not $button) { continue }
                $handle = [System.IntPtr]$button.Current.NativeWindowHandle
                $sent = [TooE2E.Message]::PostMessage($handle, 0x00F5, [System.IntPtr]::Zero, [System.IntPtr]::Zero)
                Add-Content -Path $Journal -Encoding utf8BOM -Value "$(Get-Date -Format o) BM_CLICK ${sent}: $($dialog.Current.Name)"
                Start-Sleep -Seconds 2
            }
        }
        Start-Sleep -Milliseconds 500
    }
}

function Show-Text {
    # Okno z polem tekstowym zastępuje Notatnik: Notatnik ze Sklepu w czystej maszynie nie otwiera okna przy pierwszym starcie.
    # Okno przetwarza komunikaty przez $Seconds sekund, bo pomocnik kopiuje zaznaczenie symulowanym Ctrl+C.
    Add-Type -AssemblyName System.Windows.Forms
    $form = New-Object System.Windows.Forms.Form
    $form.Text = 'too-e2e-zaznaczenie'
    $form.Width = 640; $form.Height = 240
    $form.StartPosition = 'Manual'; $form.Left = 80; $form.Top = 80
    $form.TopMost = $true
    $box = New-Object System.Windows.Forms.TextBox
    $box.Multiline = $true; $box.Dock = 'Fill'; $box.Text = $Text
    $form.Controls.Add($box)
    # Pierwsze pokazanie okna przejmuje stan startowy procesu (Start-Process -WindowStyle Hidden), więc okno jest pokazywane ponownie.
    $form.Show()
    $form.Hide()
    $form.Show()
    $form.WindowState = 'Normal'
    $end = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $end -and $form.Visible) {
        [System.Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 50
    }
    $form.Close()
}

function Get-AppWindows {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $ids = @(Get-Process $Process -ErrorAction SilentlyContinue | ForEach-Object Id)
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $all = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    $found = foreach ($w in $all) {
        $c = $w.Current
        if ($ids -contains $c.ProcessId) {
            $r = $c.BoundingRectangle
            [ordered]@{ name = $c.Name; class = $c.ClassName; offscreen = $c.IsOffscreen; x = [int]$r.X; y = [int]$r.Y; width = [int]$r.Width; height = [int]$r.Height }
        }
    }
    # UI Automation pomija okna ukryte, a ikona zasobnika ma ukryte okno komunikatów; EnumWindows podaje klasy wszystkich okien procesu.
    Add-Type -Namespace TooE2E -Name Windows -MemberDefinition @'
public delegate bool Visit(System.IntPtr h, System.IntPtr p);
[DllImport("user32.dll")] public static extern bool EnumWindows(Visit v, System.IntPtr p);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint id);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(System.IntPtr h, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h);
public static System.Collections.Generic.List<string> Classes(uint[] ids, bool visible) {
    var result = new System.Collections.Generic.List<string>();
    EnumWindows((h, p) => {
        uint id; GetWindowThreadProcessId(h, out id);
        if (System.Array.IndexOf(ids, id) >= 0 && IsWindowVisible(h) == visible) {
            var s = new System.Text.StringBuilder(256); GetClassName(h, s, 256); result.Add(s.ToString());
        }
        return true;
    }, System.IntPtr.Zero);
    return result;
}
'@
    $hidden = [TooE2E.Windows]::Classes([uint32[]]$ids, $false)
    @{ running = ($ids.Count -gt 0); windows = @($found); hiddenClasses = @($hidden | Sort-Object -Unique) } | ConvertTo-Json -Compress -Depth 4
}

switch ($Action) {
    'confirm' { Confirm-Dialogs }
    'show-text' { Show-Text }
    'windows' { Get-AppWindows }
    default { throw "nieznane działanie: $Action" }
}

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
