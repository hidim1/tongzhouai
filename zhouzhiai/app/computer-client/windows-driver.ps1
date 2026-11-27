$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ZhouzhiInput {
 [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L,T,R,B; }
 [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION u; }
 [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
 [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx,dy; public uint mouseData,dwFlags,time; public UIntPtr dwExtraInfo; }
 [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk,wScan; public uint dwFlags,time; public UIntPtr dwExtraInfo; }
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT rect);
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] inputs,int size);
 [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
 [DllImport("user32.dll")] public static extern IntPtr GetThreadDpiAwarenessContext();
 [DllImport("user32.dll")] public static extern int GetAwarenessFromDpiAwarenessContext(IntPtr value);
 [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
 public static void Unicode(string s) { foreach(char c in s) { var a=new INPUT[2];a[0].type=1;a[0].u.ki.wScan=c;a[0].u.ki.dwFlags=4;a[1]=a[0];a[1].u.ki.dwFlags=6;if(SendInput(2,a,Marshal.SizeOf(typeof(INPUT)))!=2)throw new Exception("Windows blocked input"); } }
 public static void Mouse(uint flags,uint data) { var a=new INPUT[1];a[0].type=0;a[0].u.mi.dwFlags=flags;a[0].u.mi.mouseData=data;if(SendInput(1,a,Marshal.SizeOf(typeof(INPUT)))!=1)throw new Exception("Windows blocked mouse"); }
}
'@
try { [void][ZhouzhiInput]::SetProcessDpiAwarenessContext([IntPtr](-4));if([ZhouzhiInput]::GetAwarenessFromDpiAwarenessContext([ZhouzhiInput]::GetThreadDpiAwarenessContext()) -ne 2){throw 'DPI context unavailable'} } catch { [Console]::WriteLine('{"ok":false,"error":"Windows 显示缩放坐标无法核实，未启用控制"}');exit 1 }
$script:Observation = $null
function Get-WindowState {
 $h=[ZhouzhiInput]::GetForegroundWindow();$pidValue=[uint32]0;[void][ZhouzhiInput]::GetWindowThreadProcessId($h,[ref]$pidValue)
 if($h -eq [IntPtr]::Zero -or $pidValue -eq 0) { throw 'Windows 桌面当前不可操作' }
 $process=Get-Process -Id $pidValue -ErrorAction Stop;$rect=New-Object ZhouzhiInput+RECT
 [void][ZhouzhiInput]::GetWindowRect($h,[ref]$rect)
 @{ handle=$h.ToInt64().ToString();pid=$pidValue;process=$process.ProcessName;title=$process.MainWindowTitle;rect=@($rect.L,$rect.T,$rect.R,$rect.B);signature=($h.ToInt64().ToString()+'|'+$process.MainWindowTitle+'|'+($rect.L,$rect.T,$rect.R,$rect.B -join ',')) }
}
function Assert-Interactive($state) {
 if($state.process -match '^(powershell|pwsh|cmd|WindowsTerminal|conhost|consent|CredentialUIBroker|LogonUI|regedit|mmc|Taskmgr|ProcessHacker|procexp|mintty|wsl|Code|devenv|WindowsPowerShellISE)$') { throw '当前为命令、安全或开发界面，请由本机用户操作' }
 if($state.title -match '(?i)Windows PowerShell|命令提示符|用户账户控制|User Account Control|管理员[:：]|Administrator[:：]') { throw '当前界面需要本机用户操作' }
 try { $focus=[System.Windows.Automation.AutomationElement]::FocusedElement;if($focus -and $focus.Current.IsPassword) { throw '密码字段请由本机用户填写' } } catch [System.InvalidOperationException] { throw '当前控件不可操作，请重新观察' }
}
function Observe-Screen {
 $state=Get-WindowState;$bounds=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds
 $image=New-Object System.Drawing.Bitmap($bounds.Width,$bounds.Height);$graphics=[System.Drawing.Graphics]::FromImage($image)
 $resized=$null;$scaled=$null;$stream=New-Object System.IO.MemoryStream
 try {
  $graphics.CopyFromScreen($bounds.Left,$bounds.Top,0,0,$bounds.Size)
  $ratio=[Math]::Min(1.0,1600.0/[Math]::Max($bounds.Width,$bounds.Height));$width=[Math]::Max(1,[int]($bounds.Width*$ratio));$height=[Math]::Max(1,[int]($bounds.Height*$ratio))
  $resized=New-Object System.Drawing.Bitmap($width,$height);$scaled=[System.Drawing.Graphics]::FromImage($resized);$scaled.DrawImage($image,0,0,$width,$height);$resized.Save($stream,[System.Drawing.Imaging.ImageFormat]::Jpeg)
  $id='obs-'+[guid]::NewGuid().ToString();$script:Observation=@{id=$id;at=[DateTime]::UtcNow;window=$state;bounds=$bounds;width=$width;height=$height}
  $elements=@();try {
   $root=[System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]([long]$state.handle));$walker=[System.Windows.Automation.TreeWalker]::ControlViewWalker;$queue=New-Object System.Collections.Queue;$queue.Enqueue($root)
   $seen=0;while($queue.Count -gt 0 -and $seen -lt 100) {
    $item=$queue.Dequeue();$seen++;$current=$item.Current
    if(-not $current.IsPassword -and -not $current.IsOffscreen -and $current.Name) {$r=$current.BoundingRectangle;$elements+=@{name=($current.Name.Substring(0,[Math]::Min(180,$current.Name.Length)));type=$current.ControlType.ProgrammaticName;x=[int](($r.X-$bounds.Left)*$ratio);y=[int](($r.Y-$bounds.Top)*$ratio);width=[int]($r.Width*$ratio);height=[int]($r.Height*$ratio)}}
    $child=$walker.GetFirstChild($item);$siblings=0;while($child -and $siblings -lt 30 -and $queue.Count -lt 100) {$queue.Enqueue($child);$child=$walker.GetNextSibling($child);$siblings++}
   }
  } catch { $elements=@() }
  @{ok=$true;observationId=$id;window=($state.process+' · '+$state.title);screen=@{width=$width;height=$height;jpeg=[Convert]::ToBase64String($stream.ToArray())};elements=@($elements)}
 } finally { $graphics.Dispose();$image.Dispose();if($scaled){$scaled.Dispose()};if($resized){$resized.Dispose()};$stream.Dispose() }
}
$keys=@{ENTER='{ENTER}';TAB='{TAB}';ESC='{ESC}';BACKSPACE='{BACKSPACE}';DELETE='{DELETE}';HOME='{HOME}';END='{END}';PAGEUP='{PGUP}';PAGEDOWN='{PGDN}';LEFT='{LEFT}';RIGHT='{RIGHT}';UP='{UP}';DOWN='{DOWN}';SPACE=' ';'CTRL+A'='^a';'CTRL+C'='^c';'CTRL+V'='^v';'CTRL+S'='^s';'CTRL+Z'='^z';'CTRL+Y'='^y';'CTRL+F'='^f';'ALT+TAB'='%{TAB}';'ALT+F4'='%{F4}';WIN='^{ESC}'}
while($null -ne ($line=[Console]::ReadLine())) {
 try {
  if($line.Length -gt 12000){throw '操作消息过长'};$command=$line|ConvertFrom-Json;$a=$command.args
  if([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -gt [long]$command.deadline){throw '操作已过期，不再执行'}
  if($a.action -eq 'observe'){$result=Observe-Screen}
  else {
   $ob=$script:Observation;if(-not $ob -or $ob.id -ne $a.observationId -or ([DateTime]::UtcNow-$ob.at).TotalSeconds -gt 20){throw '屏幕已过期，请重新观察'}
   $script:Observation=$null;$state=Get-WindowState;if($state.signature -ne $ob.window.signature){throw '窗口已改变，请重新观察'};if($a.action -in @('type','key')){$cx=($state.rect[0]+$state.rect[2])/2;$cy=($state.rect[1]+$state.rect[3])/2;if($cx -lt $ob.bounds.Left -or $cx -ge $ob.bounds.Right -or $cy -lt $ob.bounds.Top -or $cy -ge $ob.bounds.Bottom){throw '请先把目标窗口移到主显示器再输入'} };Assert-Interactive $state
   switch($a.action) {
    'click' {if($a.x -lt 0 -or $a.y -lt 0 -or $a.x -ge $ob.width -or $a.y -ge $ob.height){throw '点击超出屏幕范围'};$x=$ob.bounds.Left+[int]($a.x*$ob.bounds.Width/$ob.width);$y=$ob.bounds.Top+[int]($a.y*$ob.bounds.Height/$ob.height);if(-not [ZhouzhiInput]::SetCursorPos($x,$y)){throw 'Windows 未接受鼠标位置'};$down=2;$up=4;if($a.button -eq 'right'){$down=8;$up=16};[ZhouzhiInput]::Mouse($down,0);[ZhouzhiInput]::Mouse($up,0);if($a.button -eq 'double'){Start-Sleep -Milliseconds 80;[ZhouzhiInput]::Mouse(2,0);[ZhouzhiInput]::Mouse(4,0)} }
    'type' {if(-not $a.text -or $a.text.Length -gt 2000){throw '输入文本无效'};[ZhouzhiInput]::Unicode($a.text)}
    'key' {if(-not $keys.ContainsKey($a.key)){throw '不支持该快捷键'};[System.Windows.Forms.SendKeys]::SendWait($keys[$a.key])}
    'scroll' {if($a.x -lt 0 -or $a.y -lt 0 -or $a.x -ge $ob.width -or $a.y -ge $ob.height){throw '滚动位置超出屏幕'};[void][ZhouzhiInput]::SetCursorPos(($ob.bounds.Left+[int]($a.x*$ob.bounds.Width/$ob.width)),($ob.bounds.Top+[int]($a.y*$ob.bounds.Height/$ob.height)));if($a.delta -eq 0 -or [Math]::Abs($a.delta) -gt 5){throw '滚动范围无效'};$v=[int]$a.delta*120;[ZhouzhiInput]::Mouse(2048,[BitConverter]::ToUInt32([BitConverter]::GetBytes($v),0))}
    default {throw '不支持该电脑操作'}
   }
   $result=@{ok=$true;executed=$true}
  }
 } catch { $result=@{ok=$false;error=$_.Exception.Message} }
 [Console]::WriteLine(($result|ConvertTo-Json -Depth 10 -Compress))
}
