# OpenCode Desktop

基于 **Tauri 2 + React 19 + TypeScript** 的 [opencode](https://opencode.ai) 桌面客户端。

在不改动 opencode 的前提下，把原本只能跑在命令行里的 `opencode` 装进一个原生桌面窗口：`Ctrl+C` / `Ctrl+V` / 选中 / 滚动 / 粘贴图片全部是普通桌面应用的语义，不再需要和终端抢键位。

---

## 为什么做这个

在 cmd / PowerShell 里直接运行 `opencode` 时：

- `Ctrl+C` 会直接退出进程，没法当作"复制"来用；
- `Ctrl+V` 无效，粘贴不了；
- 长输出需要自己找滚动、复制，体验割裂；
- 贴截图当上下文几乎不可能。

本客户端用 **opencode 自带的 HTTP API + SSE 事件流** 做前端：Rust 后端负责启动本地 `opencode serve`，React 前端直连收发消息。**彻底脱离终端**，所以键位冲突从根上消失。

---

## 特性

- **原生复制粘贴**：`Ctrl+V` 系统粘贴，支持文本和截图（图片作为附件随消息发送）
- **安全的 `Ctrl+C`**：有选中文本 → 复制选中内容；无选中 → 中止当前生成（再按一次复制整段草稿），**永远不会退出应用**
- **流式回复**：基于 `/global/event` SSE，逐字增量渲染，不轮询
- **Markdown 渲染**：代码块语法高亮 + 一键复制、表格、任务列表
- **工具调用 & 思考过程**：折叠展示，可展开查看参数与结果
- **权限审批**：工具需要权限时弹出卡片（允许一次 / 始终允许 / 拒绝）
- **交互式提问**：opencode 发起提问时可直接在界面里作答或取消
- **会话管理**：侧栏列表、搜索过滤、新建 / 删除、按更新时间排序
- **工作目录切换**：选择目录后自动过滤该目录下的会话
- **模型选择**：顶部下拉切换 provider/model，留空沿用默认模型
- **断线自动重连**：SSE 断开后指数退避重连，状态实时显示
- **服务托管**：自动发现 `opencode.exe`、随机端口启动、健康检查、优雅关闭
- **系统托盘级清理**：关闭窗口时自动终止 `opencode serve` 进程树
- **无控制台黑窗**：后台服务以 `CREATE_NO_WINDOW` 启动
- **单一可执行文件**：前端资源内嵌，免安装版复制即可运行

---

## 快速开始

### 方式一：安装程序

运行 `发布/OpenCode Desktop_0.1.1_安装程序.exe`，按向导安装。安装器内嵌 WebView2 bootstrapper，目标机器缺少 WebView2 时会自动引导安装。

### 方式二：免安装版

直接双击 `发布/OpenCode Desktop_0.1.1_免安装版.exe` 即可运行。

> 免安装版依赖系统已有的 **WebView2 Runtime**（Windows 11 与新版 Windows 10 均自带，无需安装）。若弹出空白窗口或缺 WebView2，请改用安装程序版本。

### 方式三：源码运行

```bash
cd E:\work\OpencodeDesktop
npm install
npm run tauri:dev
```

### 前置条件

| 依赖 | 版本 | 说明 |
|---|---|---|
| Windows | 10 / 11 x64 | 当前仅在 Windows 上验证 |
| Node.js | ≥ 18 | 构建前端 |
| Rust | **1.100.1** | 由根目录 `rust-toolchain.toml` 自动固定，`rustup` 会自动安装该工具链 |
| opencode | ≥ 1.x | 需已安装并能执行 `opencode serve`，例如 `npm i -g opencode-ai` |
| WebView2 Runtime | — | 安装程序会自动引导安装；免安装版依赖系统已有 |
| VS Code Build Tools | 可选 | 仅在需要自己重新编译 Rust 时需要 |

> 客户端会自动查找 opencode：
> 1. 环境变量 `OPENCODE_BIN`
> 2. `PATH` 中的 `opencode.exe`
> 3. 常见安装位置（`%APPDATA%\npm`、nvm 各版本目录、`~/.bun/bin`、`%LOCALAPPDATA%` 等）
>
> 都找不到时，可在「设置」里手动填写 `opencode.exe` 的绝对路径并点「检测」。

---

## 使用指南

### 快捷键

| 快捷键 | 行为 |
|---|---|
| `Ctrl+V` | 系统原生粘贴；剪贴板为图片时自动作为附件 |
| `Ctrl+C` | 有选中文本 → 复制选中内容；无选中且正在生成 → 中止生成；无选中且空闲 → 复制输入框内容。**任何情况下都不会退出应用** |
| `Ctrl+Enter` | 发送消息（始终可用） |
| `Enter` | 换行；在快捷键弹层里勾选「Enter 直接发送」后可直接发送 |
| `Shift+Enter` | 换行 |
| `Esc` | 中止当前生成 |

输入框右侧的键盘图标可以展开快捷键说明并切换发送方式。

### 界面布局

```
┌───────────────┬──────────────────────────────────────────────┐
│  会话列表      │ 顶栏：会话标题 / 工作目录 / 模型 / 连接状态    │
│  ＋ 新建会话   ├──────────────────────────────────────────────┤
│  搜索          │                                              │
│  目录切换      │   消息流：Markdown + 代码高亮 + 工具调用卡片   │
│  ...          │                                              │
│               ├──────────────────────────────────────────────┤
│               │ 审批卡片（权限 / 提问）+ 输入框 + 发送/中止按钮  │
└───────────────┴──────────────────────────────────────────────┘
```

- **新建会话**：左侧「新建会话」会在当前工作目录下创建会话（若未选目录则使用默认目录）
- **切换目录**：点击目录按钮选择一个文件夹，会话列表自动过滤到该目录
- **模型选择**：顶栏下拉，选项来自 opencode 配置；留空使用默认模型
- **重启服务**：顶栏刷新图标重启 `opencode serve`（改完 opencode 配置后使用）

### 设置

右上角齿轮打开设置：

- **opencode 可执行文件路径**：留空自动检测；填写后可点「检测」验证是否找到
- **工作目录**：选择后立即生效

设置保存在浏览器本地存储（`opencode-desktop.*` 前缀的键），包括：上次会话、工作目录、自定义路径、模型覆盖。

---

## 架构

```
┌──────────────────────────── OpenCode Desktop ───────────────────────────┐
│                                                                         │
│  React 19 + TypeScript (WebView2)        Rust (Tauri 2)                 │
│  ┌────────────────────────────┐          ┌────────────────────────────┐  │
│  │ App.tsx                    │  invoke  │ lib.rs (commands)          │  │
│  │  ├─ Sidebar                │ ───────► │  ├─ start_server           │  │
│  │  ├─ MessageView            │          │  ├─ stop_server            │  │
│  │  ├─ ApprovalBar            │          │  ├─ probe_opencode         │  │
│  │  └─ Composer               │          │  └─ pick_directory         │  │
│  │ useOpenCode (状态/事件流)  │          │ opencode.rs (ServerState)  │  │
│  │ api/opencode.ts (HTTP/SSE) │          │  ├─ 查找 opencode.exe      │  │
│  └─────────────┬──────────────┘          │  ├─ 启动 serve --port 0    │  │
│                │                         │  ├─ 解析监听地址 + 健康检查 │  │
│                │ HTTP + SSE              │  └─ Job Object 回收进程树   │  │
└────────────────┼─────────────────────────┴────────────────────────────┘  │
                 │                                                         │
                 ▼                                                         │
        http://127.0.0.1:<随机端口>                                        │
        opencode serve（后台子进程，无窗口）                                │
        ├─ /session          会话 CRUD                                     │
        ├─ /session/{id}/message        消息历史                           │
        ├─ /session/{id}/prompt_async   发送消息（异步，结果走 SSE）        │
        ├─ /session/{id}/abort          中止生成                           │
        ├─ /permission/{id}/reply       权限审批                           │
        ├─ /question/{id}/reply|reject  交互提问                           │
        ├─ /global/event                SSE 事件流                         │
        └─ /config/providers            模型列表                           │
```

### 为什么不用 PTY + xterm.js

opencode 1.x 原生提供 HTTP API 与 SSE 事件流，并且 CORS 放行 `tauri://localhost`。用它自己的服务端接口比在假终端里模拟 TUI 稳定得多，也天然支持富文本渲染。客户端的 `opencode serve` 由 Rust 启动，端口随机（`--port 0`），不与其他工具冲突。

### 进程生命周期

1. 前端首次 `invoke("start_server")`，Rust 查找 opencode 并启动 `serve --port 0`；
2. 从 stdout 解析 `listening on http://127.0.0.1:<port>`，轮询 `/global/health` 确认可用；
3. 前端拿到 `baseUrl` 后建立 SSE 连接并加载会话、模型；
4. 窗口销毁（`WindowEvent::Destroyed`）时调用 `stop()` 清理；
5. Windows 上子进程挂在 **Job Object**（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`）下，关闭句柄即整棵进程树终止，不依赖 `taskkill`。

---

## 项目结构

```
OpencodeDesktop/
├─ package.json                 # 前端依赖与脚本
├─ vite.config.ts               # Vite 配置（端口 1420，忽略 src-tauri/target）
├─ rust-toolchain.toml          # 固定 Rust 1.100.1
├─ index.html
├─ src/
│  ├─ main.tsx / App.tsx        # 入口与整体布局、设置弹窗
│  ├─ styles.css                # 全部样式（暗色主题）
│  ├─ types.ts                  # opencode 数据结构类型
│  ├─ api/opencode.ts           # HTTP 客户端 + SSE 连接与重连
│  ├─ hooks/useOpenCode.ts      # 状态机、事件分发、会话/消息/审批操作
│  └─ components/
│     ├─ Sidebar.tsx            # 会话列表、搜索、目录切换
│     ├─ MessageView.tsx        # 消息渲染（Markdown/代码/工具/推理）
│     ├─ Composer.tsx           # 输入框、快捷键、图片粘贴
│     └─ ApprovalBar.tsx        # 权限审批与提问卡片
├─ src-tauri/
│  ├─ Cargo.toml                # Rust 依赖
│  ├─ tauri.conf.json           # 窗口、打包、Windows 打包配置
│  ├─ capabilities/default.json # Tauri 权限（仅 core + dialog）
│  ├─ build.rs                  # 自动定位 Windows SDK 的 rc.exe
│  ├─ icons/                    # 应用图标（png / ico）
│  └─ src/
│     ├─ main.rs                # 入口（release 隐藏控制台）
│     ├─ lib.rs                 # Tauri commands 与窗口事件
│     └─ opencode.rs            # opencode 查找/启动/健康检查/停止 + 单测
├─ 发布/                         # 构建产物
│  ├─ OpenCode Desktop_0.1.1_安装程序.exe
│  └─ OpenCode Desktop_0.1.1_免安装版.exe
└─ .workbuddy/                  # 项目工作记录
```

---

## 开发

```bash
npm run dev          # 仅启动 Vite 前端（浏览器调试，需自行处理 Tauri invoke）
npm run build        # tsc 类型检查 + vite 构建到 dist/
npm run tauri:dev    # 启动完整桌面应用（开发模式）
npm run tauri:build  # 构建 Release exe + NSIS 安装程序
```

Rust 单测（含真实启动/停止 opencode 的链路测试）：

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

### 关键配置说明

- `vite.config.ts` 必须设置 `optimizeDeps.entries: ["index.html"]` 与 `watch.ignored: ["**/src-tauri/target/**"]`，否则 Vite 会扫描 Tauri 生成的临时 HTML，导致前端白屏。
- `src-tauri/build.rs` 会自动从 Windows SDK 目录查找 `rc.exe` 并写入 `RC` 环境变量，供 `tauri-winres` 嵌入图标与清单。
- `bundle.targets` 固定为 `["nsis"]`（本机 WiX 工具链不完整时 MSI 打包会失败）；`windows.webviewInstallMode` 设为 `embedBootstrapper`。

---

## 构建与分发

```bash
# 前端
npm install
npm run build

# Windows 产物（输出到 src-tauri/target/release 与 bundle/nsis）
npm run tauri:build
```

产物：

| 文件 | 路径 | 说明 |
|---|---|---|
| 可执行文件 | `src-tauri/target/release/opencode-desktop.exe` | 免安装单文件（约 9 MB） |
| NSIS 安装程序 | `src-tauri/target/release/bundle/nsis/OpenCode Desktop_0.1.1_x64-setup.exe` | 约 4 MB，内嵌 WebView2 bootstrapper |

构建完成后把两个文件复制到 `发布/` 下（保留中文文件名便于识别）。

### 关于杀毒软件误报

未签名的自制 exe 常被 360 等安全软件启发式拦截。本项目已针对性规避高危特征：

- ✅ 不使用 `taskkill` 强杀进程树，改为 Windows Job Object 回收
- ✅ 不通过 `cmd.exe /C` 间接启动子进程，直接拉起原生 `opencode.exe`
- ✅ 不调用隐藏窗口之外的可疑系统工具（`CREATE_NO_WINDOW` 仅隐藏控制台）
- ✅ 不包含自修改代码、注入、下载器等行为
- ✅ 补全 PE 版本信息（产品名、版权、描述）

彻底解决仍建议：

1. **代码签名**（最有效）：用 OV/EV 证书对 exe 签名
   ```bat
   signtool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /sha1 <证书指纹> opencode-desktop.exe
   ```
2. **提交误报**：<http://open.soft.360.cn/report.php>
3. 本机开发：360 安全卫士 → 设置 → 安全防护中心 → 勾选「开发者模式」，信任 `src-tauri\target` 目录

> 建议用 `npm run tauri:build` 的 release 产物测试杀软；debug 版带调试符号，误报率明显更高。

---

## 常见问题

**Q：启动后显示"未找到 opencode 可执行文件"或"连接失败"？**
在顶栏「设置」里手动填写 `opencode.exe` 的绝对路径（例如 `D:\Tools\nvm\v22.13.1\node_modules\opencode-ai\bin\opencode.exe`），点「检测」确认后「保存并重启服务」。

**Q：出现一个空白控制台 / 黑窗？**
已通过 `CREATE_NO_WINDOW` 隐藏 `opencode serve` 的控制台窗口。若仍看到窗口，请在命令行 `tasklist` 确认是其他程序（如 360、浏览器 DevTools）弹出，并反馈窗口标题。

**Q：消息里显示 `This API key has expired`？**
这是 opencode 账号凭据过期，与客户端无关。到 OpenCode Console 重新生成 API Key 或重新登录即可。

**Q：界面空白 / 白屏？**
确认使用的是 `npm run tauri:build` 的 release 产物，而不是旧的 debug 版。若仍有问题，查看 `src-tauri/target/release` 下文件是否完整。

**Q：如何切换模型 / 目录 / 会话？**
顶栏模型下拉切换模型；顶栏或侧栏的目录按钮切换工作目录；左侧列表切换会话，右上角图标可搜索。

**Q：会话数据存在哪里？**
由 opencode 自身管理（`~/.local/share/opencode` 等其默认路径）；本客户端只保存 UI 偏好（上次会话、目录、模型覆盖）在 WebView 本地存储中。

**Q：为什么需要 Rust 1.100.1？**
Tauri 2.13 要求较高 MSRV，项目根目录的 `rust-toolchain.toml` 会固定该版本，`rustup` 会自动下载。

---

## 版本

当前版本 **0.1.1**。

---

## 许可

私人项目，未指定开源许可。
