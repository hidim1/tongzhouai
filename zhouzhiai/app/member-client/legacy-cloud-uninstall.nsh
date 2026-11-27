; Included only by the Mac-service installer. Never trust an arbitrary command
; from the registry, remove AppData, or touch the Mac-service registration.
Var LegacyCloudDir
Var LegacyCloudCommand
Var LegacyCloudPublisher
Var LegacyCloudName
Var LegacyCloudBackup
Var LegacyCloudExit
Var LegacyCloudHandle

Function PreserveLegacyCloudAuthorization
  StrCpy $LegacyCloudBackup ""
  IfFileExists "$APPDATA\舟知\installation.enc" 0 cloud_backup_done
  IfFileExists "$APPDATA\舟知\Local State" 0 cloud_backup_failed
  CreateDirectory "$LOCALAPPDATA\ZhouzhiUpgradeBackup"
  ClearErrors
  GetTempFileName $LegacyCloudBackup "$LOCALAPPDATA\ZhouzhiUpgradeBackup"
  IfErrors cloud_backup_failed
  Delete "$LegacyCloudBackup"
  CreateDirectory "$LegacyCloudBackup"
  IfErrors cloud_backup_failed
  ClearErrors
  CopyFiles /SILENT "$APPDATA\舟知\installation.enc" "$LegacyCloudBackup"
  IfErrors cloud_backup_failed
  IfFileExists "$LegacyCloudBackup\installation.enc" 0 cloud_backup_failed
  CopyFiles /SILENT "$APPDATA\舟知\Local State" "$LegacyCloudBackup"
  IfErrors cloud_backup_failed
  IfFileExists "$LegacyCloudBackup\Local State" 0 cloud_backup_failed
  IfFileExists "$APPDATA\舟知\remembered-login.enc" 0 cloud_backup_done
  CopyFiles /SILENT "$APPDATA\舟知\remembered-login.enc" "$LegacyCloudBackup"
  IfErrors cloud_backup_failed
  Goto cloud_backup_done
cloud_backup_failed:
  SetRegView 32
  MessageBox MB_ICONSTOP "原设备授权无法完整备份，未卸载旧版。请退出舟知后重试，或联系管理员。"
  SetErrorLevel 2
  Abort
cloud_backup_done:
FunctionEnd

Function RestoreLegacyCloudAuthorization
  StrCmp $LegacyCloudBackup "" cloud_restore_done
  ; Restore the encrypted identity and its encryption context together only if
  ; the old uninstaller removed them. Existing profiles are never reset.
  IfFileExists "$APPDATA\舟知\installation.enc" cloud_restore_key
  CreateDirectory "$APPDATA\舟知"
  ClearErrors
  CopyFiles /SILENT "$LegacyCloudBackup\Local State" "$APPDATA\舟知"
  IfErrors cloud_restore_failed
  CopyFiles /SILENT "$LegacyCloudBackup\installation.enc" "$APPDATA\舟知"
  IfErrors cloud_restore_failed
cloud_restore_key:
  IfFileExists "$APPDATA\舟知\Local State" cloud_restore_login
  ClearErrors
  CopyFiles /SILENT "$LegacyCloudBackup\Local State" "$APPDATA\舟知"
  IfErrors cloud_restore_failed
cloud_restore_login:
  IfFileExists "$APPDATA\舟知\remembered-login.enc" cloud_restore_done
  IfFileExists "$LegacyCloudBackup\remembered-login.enc" 0 cloud_restore_done
  ClearErrors
  CopyFiles /SILENT "$LegacyCloudBackup\remembered-login.enc" "$APPDATA\舟知"
  IfErrors cloud_restore_failed
  Goto cloud_restore_done
cloud_restore_failed:
  SetRegView 32
  MessageBox MB_ICONSTOP "授权资料恢复未完成，备份已保留在：$\r$\n$LegacyCloudBackup$\r$\n请联系管理员，不要重新消耗激活码。"
  SetErrorLevel 2
  Abort
cloud_restore_done:
FunctionEnd

Function RemoveLegacyCloudClient
  SetShellVarContext current
  StrCpy $LegacyCloudDir "$LOCALAPPDATA\Programs\Zhouzhi"
  SetRegView 32
  ReadRegStr $LegacyCloudName HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZhouzhiMember" "DisplayName"
  StrCmp $LegacyCloudName "" 0 cloud_registration_found
  SetRegView 64
  ReadRegStr $LegacyCloudName HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZhouzhiMember" "DisplayName"
  StrCmp $LegacyCloudName "" cloud_no_registration
cloud_registration_found:
  ReadRegStr $LegacyCloudPublisher HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZhouzhiMember" "Publisher"
  ReadRegStr $LegacyCloudCommand HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZhouzhiMember" "UninstallString"
  StrCmp $LegacyCloudName "舟知" 0 cloud_unknown
  StrCmp $LegacyCloudPublisher "同舟纵横" 0 cloud_unknown
  StrCmp $LegacyCloudCommand '$\"$LegacyCloudDir\Uninstall.exe$\"' cloud_verified
  StrCmp $LegacyCloudCommand "$LegacyCloudDir\Uninstall.exe" 0 cloud_unknown
cloud_verified:
  IfFileExists "$LegacyCloudDir\Uninstall.exe" 0 cloud_unknown
  ; A running old client must be closed by the user; do not kill all processes
  ; named 舟知.exe (that could also close the current Mac-service client).
  IfFileExists "$LegacyCloudDir\舟知.exe" 0 cloud_not_running
  System::Call 'kernel32::CreateFileW(w "$LegacyCloudDir\舟知.exe", i 0x40000000, i 0, p 0, i 3, i 0, p 0)p.s'
  Pop $LegacyCloudHandle
  StrCmp $LegacyCloudHandle -1 cloud_running
  System::Call 'kernel32::CloseHandle(p $LegacyCloudHandle)'
cloud_not_running:
  Call PreserveLegacyCloudAuthorization
  DetailPrint "正在卸载旧云端客户端，保留账号与本机授权资料…"
  ClearErrors
  ; _?= is deliberately last and unquoted: NSIS then waits for the real
  ; uninstaller, instead of only waiting for its temporary launcher to exit.
  ExecWait '$\"$LegacyCloudDir\Uninstall.exe$\" /S _?=$LegacyCloudDir' $LegacyCloudExit
  IfErrors cloud_uninstall_failed
  Call RestoreLegacyCloudAuthorization
  StrCmp $LegacyCloudExit 0 0 cloud_uninstall_failed
  IfFileExists "$LegacyCloudDir\舟知.exe" cloud_uninstall_failed
  Delete "$LegacyCloudDir\Uninstall.exe"
  RMDir "$LegacyCloudDir"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZhouzhiMember"
  SetRegView 32
  DetailPrint "旧云端客户端已卸载，继续安装 Mac 服务版。"
  Return
cloud_no_registration:
  ; An unregistered/portable copy is not safe to delete by directory name.
  IfFileExists "$LegacyCloudDir\舟知.exe" cloud_unknown
  SetRegView 32
  Return
cloud_running:
  SetRegView 32
  MessageBox MB_ICONSTOP "请先完全退出旧版舟知（包括桌面助手和托盘图标），再重新运行此安装包。旧版尚未卸载。"
  SetErrorLevel 2
  Abort
cloud_unknown:
  SetRegView 32
  MessageBox MB_ICONSTOP "检测到旧版或同名程序，但无法核实其卸载信息。为避免误删，已停止安装；请先通过 Windows 设置卸载旧云端版舟知。"
  SetErrorLevel 2
  Abort
cloud_uninstall_failed:
  Call RestoreLegacyCloudAuthorization
  SetRegView 32
  MessageBox MB_ICONSTOP "旧云端版未能完整卸载，已停止安装新版。授权备份已保留，请退出旧客户端后重试，或联系管理员。"
  SetErrorLevel 2
  Abort
FunctionEnd
