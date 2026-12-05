# Monk: reads the address bar of a browser window through Windows UI Automation.
# The app sends one window handle per line on stdin; this prints "OK <address>" or "ERR" per line.
# Read-only: it never clicks, types or changes anything.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$edit = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
[Console]::Out.WriteLine('READY')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  try {
    $el = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][Int64]$line)
    $box = $el.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $edit)
    $v = ''
    if ($box -ne $null) {
      $p = $box.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
      $v = $p.Current.Value
    }
    [Console]::Out.WriteLine('OK ' + $v)
  } catch {
    [Console]::Out.WriteLine('ERR')
  }
}
