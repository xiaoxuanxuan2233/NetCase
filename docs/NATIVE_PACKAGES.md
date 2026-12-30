# 原生软件打包

Windows 使用 PyInstaller 单文件 EXE；macOS 使用 `.app` 加 DMG；Linux x64 使用 AppImage。各平台在对应的原生系统上构建，不交叉编译。

## 启动与退出

macOS / Linux 的入口是 `backend/desktop.py`。Tk 的主线程处理窗口与按钮，另一个线程运行 Uvicorn 和 asyncio 网络服务。窗口定期读取服务状态，因此网络任务不会阻塞窗口。关闭窗口会请求服务退出，最多给正在进行的服务任务三秒收尾；未完成的诊断可能被中断。

窗口只负责打开浏览器、显示本机地址和退出服务。诊断界面仍是 React，接口的 Host / Origin 校验、并发上限和目标地址控制沿用后端实现。Windows 的入口仍是 `backend/launcher.py`。

## 构建

发布包使用 Python 3.12，版本号读取自 `backend/pyproject.toml`。其他 Python 版本可用于源码测试，打包前需要先核对对应的运行时许可。前端开发环境见 [README](../README.md)。

```bash
cd frontend
npm ci
npm run build
cd ../backend
uv sync --locked --python 3.12
uv pip install --python .venv pyinstaller==6.22.3
```

然后在 `backend` 目录运行：

```bash
uv run --no-sync python ../packaging/build.py
```

macOS 需要系统自带的 `hdiutil`、`codesign`。Linux 构建先安装 `xvfb`、`xauth` 和 `desktop-file-utils`，再从项目根目录执行 `python packaging/fetch_appimage_tools.py`。工具只从 AppImage 官方仓库下载，并核对固定 SHA-256；上游文件变化时会拒绝继续，维护者应检查新版本后再更新摘要。

输出位于 `release-dist/`。每个安装包附有同名 `.sha256` 文件和一份独立的第三方声明。包内也含项目许可与第三方声明。生成方式和来源见[依赖说明](DEPENDENCIES.md)。

## 核对下载

在下载目录中执行对应命令，将完整的 64 位十六进制摘要与同名 `.sha256` 文件逐位比较。macOS Intel 用户将文件名中的 `arm64` 换成 `x64`。

| 平台 | 命令 |
| --- | --- |
| Windows PowerShell | `Get-FileHash .\NetCase-0.1.0-windows-x64.exe -Algorithm SHA256` |
| macOS | `shasum -a 256 NetCase-0.1.0-macos-arm64.dmg` |
| Linux | `sha256sum -c NetCase-0.1.0-linux-x64.AppImage.sha256` |

摘要不一致时请勿运行。校验和只能用来核对文件内容，不能替代开发者签名或系统安全检查。

## 自动验收

- 后端单元测试覆盖服务器启动、退出、启动中取消和端口冲突；这些测试使用本地服务器和临时数据库。
- Windows EXE 单独复制到含中文、空格的目录后运行，检查 API 和页面。
- DMG 完成磁盘映像校验和挂载，从映像复制应用到独立目录后检查临时签名、API、页面、图形窗口和退出。
- AppImage 在独立目录通过 `--appimage-extract-and-run` 检查 API、页面和图形窗口；图形测试使用 Xvfb，不要求 CI 配置 FUSE。

`--self-test` 会检查打包后的 API、网页和静态资源。macOS / Linux 还支持 `--self-test-gui` 验证图形窗口启动及退出、`--no-gui` 使用终端。`--no-browser` 可阻止自动打开浏览器。

这些检查不等同于用户设备上的完整验收。macOS 公证、下载隔离提示、不同 Linux 桌面和 FUSE 配置、真实 ICMP 权限仍需实机验证。不会关闭系统安全验证来通过打包测试。

## GitHub 发布

[原生构建工作流](../.github/workflows/native-packages.yml) 在 PR 和手动构建时只产出验收文件。v0.1.0 的发布步骤限定在原仓库的 main 分支和指定发布提交。所有原生构建通过后，工作流会检查主分支提交、版本、四份校验文件和第三方声明，再创建标签和 Release。已有同名标签或 Release 不会被覆盖。
