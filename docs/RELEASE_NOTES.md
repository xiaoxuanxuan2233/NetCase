# NetCase v0.1.0

输入网址，按回车即可检查连接。NetCase 会根据检测结果解释问题，并建议下一步怎么排查。无需账号，记录保存在本机。

Enter a website and press Enter to check the connection. NetCase explains what happened and suggests a next step. No account is required. Your history stays on your device.

[中文指南](https://github.com/xiaoxuanxuan2233/NetCase/blob/v0.1.0/README.md) · [English guide](https://github.com/xiaoxuanxuan2233/NetCase/blob/v0.1.0/README_EN.md) · [文件校验 / Verify downloads](https://github.com/xiaoxuanxuan2233/NetCase/blob/v0.1.0/docs/NATIVE_PACKAGES.md#核对下载) · [验收记录 / Test record](https://github.com/xiaoxuanxuan2233/NetCase/blob/v0.1.0/docs/RELEASE_ACCEPTANCE.md)

## 下载 / Download

| 平台 / Platform | 下载 / Download | 启动 / Launch |
| --- | --- | --- |
| Windows x64 | [EXE](https://github.com/xiaoxuanxuan2233/NetCase/releases/download/v0.1.0/NetCase-0.1.0-windows-x64.exe) | 双击运行。Open the EXE. |
| macOS Apple Silicon | [DMG](https://github.com/xiaoxuanxuan2233/NetCase/releases/download/v0.1.0/NetCase-0.1.0-macos-arm64.dmg) | 拖入“应用程序”后打开。Drag to Applications and open. |
| macOS Intel | [DMG](https://github.com/xiaoxuanxuan2233/NetCase/releases/download/v0.1.0/NetCase-0.1.0-macos-x64.dmg) | 拖入“应用程序”后打开。Drag to Applications and open. |
| Linux x64 | [AppImage](https://github.com/xiaoxuanxuan2233/NetCase/releases/download/v0.1.0/NetCase-0.1.0-linux-x64.AppImage) | 允许执行后打开。Make executable and open. |

各平台的 `.sha256` 校验文件和第三方许可声明见下方 Assets。每个版本都已包含运行环境。

The Assets section includes a `.sha256` file and third-party notices for each package. The runtime is bundled.

## 第一次使用

1. 等浏览器打开，输入 `example.com`，保留“快速检查”，按回车。
2. 查看结论和证据。需要检查网页响应、Ping 或路由时，可切换到“完整诊断”。每个选项都有简短说明。
3. 退出时，在 Windows 启动终端按 `Ctrl+C`，或关闭 macOS 和 Linux 的启动控制窗口。仅关闭浏览器会保留本地服务。

**本版改进** 包括置顶的语言切换、窄屏布局、分批恢复 JSON 报告和进度读取重试。系统 DNS 降级、部分地址连接失败和无法执行的检查会明确标注。复制摘要与导出报告使用相同的脱敏处理，分享前仍请核对备注等内容。

界面支持中英文，检测证据和分析结论保留中文。服务只监听本机 `127.0.0.1`。默认使用系统 DNS，检测内网目标或选用公共 DNS 需要主动开启。Ping 和路由追踪受系统权限及网络环境影响。

## First check

1. When your browser opens, enter `example.com`, leave **Quick check** selected and press Enter.
2. Read the findings and expand the evidence. Choose **Full diagnosis** for HTTP, Ping and traceroute. Each option has a short explanation.
3. To quit, press `Ctrl+C` in the Windows launch terminal or close the desktop controller on macOS or Linux. Closing the browser alone leaves the service running.

**Highlights** include a language switch at the top, a layout for narrow screens, batch JSON recovery and retryable progress updates. Results identify DNS fallback, partial connection failures and skipped checks. Copied summaries and exports share the same redaction rules. Review notes and other details before sharing.

The interface supports English and Chinese. Diagnostic evidence and findings remain in Chinese. The service listens only on `127.0.0.1`. Public DNS providers and local targets require opt-in. Ping and traceroute depend on system permissions and network conditions.

## 平台说明 / Platform notes

Windows 程序未签名。macOS 应用使用临时签名，尚无 Developer ID 签名和 Apple 公证。Linux 包在 Ubuntu 22.04 上构建，需要兼容的 glibc。FUSE 不可用时可加 `--appimage-extract-and-run`，无图形环境时可加 `--no-gui`。

Windows binaries are unsigned. macOS builds use an ad-hoc signature without Developer ID signing or Apple notarization. Linux builds target a glibc environment compatible with Ubuntu 22.04. Use `--appimage-extract-and-run` if FUSE is unavailable and `--no-gui` for terminal use.

```bash
chmod +x NetCase-0.1.0-linux-x64.AppImage
./NetCase-0.1.0-linux-x64.AppImage
```
