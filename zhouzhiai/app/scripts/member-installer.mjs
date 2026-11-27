// Keep legacy uninstall logic in a separate include. The installation-path
// replacement below must never rewrite the old client's detection target.
export function macServiceInstaller(source){
 if(!source.includes('!ifdef ZHOUZHI_REMOVE_CLOUD_CLIENT')||!source.includes('Call RemoveLegacyCloudClient'))throw Error('安装器缺少旧云端版迁移入口');
 return '!define ZHOUZHI_REMOVE_CLOUD_CLIENT\n'+source
  .replaceAll('Zhouzhi-V1.0-Windows-x64-Setup.exe','Zhouzhi-V1.0-MacServer-Windows-x64-Setup.exe')
  .replaceAll('Programs\\Zhouzhi','Programs\\ZhouzhiMacServer').replaceAll('Uninstall\\ZhouzhiMember','Uninstall\\ZhouzhiMacServer')
  .replaceAll('$DESKTOP\\舟知.lnk','$DESKTOP\\舟知（Mac服务）.lnk').replaceAll('$SMPROGRAMS\\舟知','$SMPROGRAMS\\舟知（Mac服务）')
  .replace('"DisplayName" "舟知"','"DisplayName" "舟知（Mac服务）"')
  .replace('安装完成后，使用管理员发放的账号、密码和单次激活码开始工作。','安装完成后，使用企业邮箱或用户名登录。优先连接公网，自动兼容公司内网。')
  .replace('需要连接网络。当前为未加密内测连接，请仅在可信网络使用。','安装前请完全退出所有舟知客户端（含桌面助手和托盘）。本安装包将卸载已登记的旧云端客户端，保留原账号与设备授权；同一台电脑、同一 Windows 用户无需重新激活。');
}
