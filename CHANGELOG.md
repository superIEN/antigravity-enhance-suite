# Changelog

本项目的所有重要版本更新与架构演进均记录于此文件。

---

## [v3.6.9] - 2026-12-27

### 主要更新
- **官方 Antigravity 桌面端 `v2.43.1+` 与 AGY 命令行 `v1.6.4+` 全栈适配**（`src/patch_sites.py` · `src/build_asar.py` · `tests/test_harness_guardrails.py`）
  - **Go 服务端位点适配**：`Site 13` 优先匹配真实实现函数 `utils.isRetryableAPIError` 以避开 `v2.43.1` 新增的 128 字节导出包装函数 `utils.IsRetryableAPIError`；`Site 15` 统一 `v2.39.0` 至 `v2.43.1+` 与命令行 `v1.6.4+` 的 58 字节 `runTaskListeners` 区间，并在二次定位时依据 `CALL time.NewTimer` 后未修改帧存储精确区分 `[rsp+0x2a0]` 与 `[rsp+0x2b0]`；`Site 16` 适配官方退役 `waitInBackground` 后的 `(*RunCommandTool).runCommand` 88 字节动态控制块（紧邻 `CALL tools.backgroundTaskTitle`，非守护后台命令默认 60 秒主动唤醒并保持 `rsi` 活出指针与二次逐字节还原）；`Site 20` 新增 `v2.43.1+` 与命令行 `v1.6.4+` 的 `jz +0x6c; [rsp+0xe0]` 候选模式。
  - **预加载特性开关补齐**：`src/build_asar.py` 与 `src/agy-enhance-loader.js` 同步开启 `enable-move-conversation-to-project`。
- **退役自建 DOM 汉化引擎并新增会话内工作项目与工作文件夹切换器**（`src/agy-enhance-loader.js` · `tests/verify_loader_sandbox.mjs`）
  - **自建汉化彻底退役**：鉴于官方 `v2.43.1` 已原生内置简体中文，移除自建 `DICT_STD` 词典、全页文本节点与 placeholder 扫描热路径、思考过程英翻中覆写、设置页语言行及 `Alt+L` 快捷键，完全保留官方原生界面与低 CPU 占用。
  - **会话内工作项目与工作文件夹切换器**：在顶部标题栏面包屑紧右侧内嵌非遮挡触发按钮（`-webkit-app-region: no-drag`）与 Shadow DOM 独立弹出面板，支持查看与切换当前会话所属项目（`UpdateConversationAnnotations`）、原地增删改当前项目绑定的本地工作文件夹（调用原生系统目录选择框并通过先读后写完整保留非本地资源），以及直接选取任意本地目录自动复用或新建项目并无刷新切入新会话（可选同步复制交接词）。

---

## [v3.6.8] - 2026-12-21

### 主要更新
- **官方 Antigravity 桌面端 `v2.35.2` 至 `v2.42.0+` 与 AGY 命令行 `v1.5.18` 至 `v1.5.32+` 全栈适配**（`src/patch_sites.py` · `src/build_ls.py` · `src/build_asar.py` · `src/hot_inject.py` · `agy_suite.py`）
  - **Electron 宿主与热注入跨代适配**：`ipcHandlers.js`、`preload.js`、`utils.js`、`main.js`、`languageServer.js` 与 `hot_inject.py` 全面兼容 `v2.40.0` 起主窗口 `http://127.0.0.1` 本地源与历史 `https://127.0.0.1` 本地源，依次覆盖 `v2.37.0` 标题栏保护、`v2.40.0` 双端口回调、`v2.41.1+` 无原生标题栏覆层空操作及单端口 `HTTP_PORT_PATTERN` 启动解析，并在 `v2.42.0+` `main.js` `onPortChanged` 回调中完整保留 `computer_1.resetComputerBrowserDeniedState()` 状态重置，同时保持 `v2.26.0` 至 `v2.41.3` 向下兼容。
  - **Go 服务端位点演进与强门禁**：适配 `Site 1`（`http.Transport` `+0xb0` 偏移）、`Site 2`（`http2.setConfigDefaults` 23 字节客户端/服务端双分支尾部）、`Site 11`（桌面端 `v2.41.1+` 与命令行 `v1.5.32+` 识别官方原生 `fs.normalizeTwoSlashWindowsDriveURI` 修复并自动跳过，盘符与 UNC 网络共享均可正常工作，缺失原生符号时强制拦截；旧版 `v2.24.0` 至 `v2.40.0` 桌面端与 `v1.5.17` 至 `v1.5.27` 命令行上该补丁为修复 `file://D:/` 双斜杠路径已知不兼容 `file://server/share/...` UNC 网络共享 URI，保留为旧版已知限制）、`Site 15`（`v2.38.0` 69 字节与 `v2.39.0` 至 `v2.42.0+` 58 字节近跳区块及三代统一上下文与唯一性校验）、`Site 16`（兼容 `v2.41.1+` 与命令行 `v1.5.32+` 移除 2 字节对齐空指令后的 `+167` 无超时汇合点及旧版 `+169` 布局，并基于未修改 `ParameterSchema` 精确推导 `+0x28/+0x48/+0x50` 偏移以确保二次定位逐字节还原）、`Site 17`（共享 `codeassistclient.newRefreshingTokenSource` 及命令行 `newUnifiedBase` 5 分钟改 20 分钟预刷新）、`Site 19`（动态定位器按 `+0x1a` / `+0x12` 前缀严格绑定各自目标序言，兼容命令行 `v1.5.32+` 的 `66 90` 2 字节对齐空指令并强制候选唯一）、`Site 20` 与 `Site 21`（兼容 `tracing.Select` 6 字节近跳与 `CALL SubagentsAndTasksIdle` 目标校验），并在 `build_ls.py` Windows PE 路径补齐按名必中门禁。
  - **命令行备份规范化与清理边界收紧**：`agy_suite.py` 兼容 Windows `agy.EXE` 大写后缀，统一归档小写规范备份名 `agy.exe.orig_<ver>.bak`，并收紧已退出 `.old` 残留二进制的清理边界。
- **回归测试扩充与多代真机验证**（`tests/test_harness_guardrails.py`）
  - 新增 `V238AdaptationTests`、`V240AdaptationTests`、`V241AdaptationTests`（含 Windows `x86_64` 真实 CPU 机器码执行与 16 组 `Site 19` 正反配对矩阵）与 `V242AdaptationTests`，31 项 Python 单元测试与 10 大项 Node 沙盒套件全部通过，6 份跨代官方 Go 二进制（桌面端 `v2.27.0` / `v2.28.0` / `v2.28.2` / `v2.41.3` / `v2.42.0` 与命令行 `v1.5.32`）全部验证幂等且逐字节还原原厂件。

---

## [v3.6.7] - 2026-11-25

### 主要更新
- **官方 Antigravity 桌面端 `v2.34.0`、`v2.35.1` 全栈兼容适配**（`src/patch_sites.py` · `src/build_ls.py` · `src/build_asar.py`）
  - 适配 Go 服务端 `v2.35.1` 符号与寄存器布局调整，覆盖未导出符号 `(*truncationDecorator).truncateIfTooLarge`（`Site 23` 单会话轨迹体积上限扩容至 `256 MB`，兼容 `cmp rcx` 七处立即数）、`utils.isRetryableAPIError` 动态栈偏移与新增 `transports.IsIncompleteEnvelopeUnexpectedEOF` 流式截断重试（`Site 13`）、`go_utils.IsNetworkError` / `neterr.IsNetworkError` 静态网络错误表扩展（`Site 14`，使用完整 `'stream reading error:'` 子串避免误匹配鉴权链路中的 `'upstream '`）以及 `startMessageWatcherLocked.func2` 立即唤醒检查（`Site 20`）。
  - 适配 Electron 宿主 `v2.34.0`、`v2.35.1` 生命周期锚点：`ipcHandlers.js` 兼容 `hasCustomWindowControls(win)` 自绘标题栏窗口保护，避免在无原生标题栏覆盖层的窗口上触发异常；`main.js` 对齐新版 `onPortChanged` 回调并保留 `authBootstrap` 令牌签发与附属窗口隔离逻辑。
- **AGY 无头命令行 `v1.5.17+` 原生支持**（`agy_suite.py` · `src/patch_sites.py` · `src/build_ls.py`）
  - `agy_suite.py` 的 `inspect`、`install`、`rollback` 原生识别独立 CLI 安装目录与 `agy(.exe)` 二进制，自动归档 `agy.exe.orig_<ver>.bak` 并落盘独立回执 `last_cli_install_receipt.json`，替换受阻时支持安全回退复原。
  - 适配命令行 `Site 19`（`[r8+0x12]` 唤醒状态机跳转）及被编译器内联至八个精确鉴权调用点的 `newRefreshingTokenSource` OAuth 预刷新窗口（`Site 17`，`5m -> 20m`）。
- **二次定位逐字节还原加固与跨页重编码修复**（`src/patch_sites.py` · `tests/test_harness_guardrails.py`）
  - 修正 `x86_64` 下 `Site 16` 已补丁态符号特征回填与 `Site 21` 对 `.(*AgentState).SubagentsAndTasksIdle` 相对调用偏移的二次还原，确保已打补丁二进制二次定位生成的 `before` 字节与原厂文件 `SHA-256` 逐字节一致。
  - 将 macOS `ARM64` 动态 `Site 13` 升级为 `(ADRP, ADD, MOV)` 整体重编码以支持跨 `4KB` 页边界寻址；扩充 `V234AdaptationTests`、`V2351AdaptationTests` 回归单测并全部通过。

---

## [v3.6.6] - 2026-11-20

### 新增与优化 (Added & Changed)
- **官方 Antigravity `v2.33.0` 全栈兼容适配与宽屏覆写摘除（`src/patch_sites.py` · `src/build_asar.py` · `src/build_ls.py` · `src/agy-enhance-loader.js` · `agy_suite.py`）**：
  - **Go 语言服务端 `v2.33.0` 位点对齐**：适配 `v2.33.0` 下的 `Site 20`（`startMessageWatcherLocked.func2`）、`Site 22`（`37B` 指令跨度）及 `Site 14`（17 槽位断流重试表），Windows `x86_64` 全套 20 处位点 100% 精准定位并支持原厂 / 旧补丁 / 新补丁三态幂等重编。
  - **Electron 宿主 `v2.33.0` `main.js` 锚点适配**：保留官方 `v2.33.0` 的 Mendel 特性刷新与 Actuator 端口同步逻辑；升级 Windows `DEFERRED_SWAP_SCRIPT` 在客户端退出瞬间自动完成 `app.asar` 无损换盘，并将任务写入、`RunOnce` 登记与归属清理全部纳入 `deferred_asar_swap.lock` 独占锁（根除并发竞态），24h 超时未换包时保留 `RunOnce` 重启兜底，且缩短启动命令（自动省略同目录冗余任务文件路径并校验 Win32 260 字符上限）。
  - **全面摘除宽屏 CSS 覆写**：移除了会破坏官方布局的宽屏宽度覆盖规则，保留原生居中阅读宽度与无损中文界面。
- **`Site 22 v2` 无符号 1M 地板升级与云端 `512K / 768K` 远程封顶反制（`src/patch_sites.py` · `src/build_ls.py` · `src/patch_sites_macos_v36.py` · `src/upgrade_db_context_limit.py`，同时致谢社区 [PR #13](https://github.com/superIEN/antigravity-enhance-suite/pull/13) 对 `512K` FeatureProvider 覆写问题的共同定位）**：
  - **根因定位**：2026-11-16 起官方云端特性开关（`applyFeatureProviderCheckpointOverrideConfig`）将 `CheckpointConfig.MaxTokenLimit` 压低至 `512,000`（`0x7d000`），绕过了旧版 Site 22 仅判断 `{0, 256,000}` 的等值分支，导致 1M 模型提前近一半就触发有损压缩。
  - **双端无符号地板补丁**：将 `utils.ClampCheckpointConfigForModelInfo` 升级为通用无符号下限地板（Windows `x86_64` 37B/34B 使用 `jae` `73 03`；macOS `ARM64` 36B 使用 `csel hs` `6420851a`），凡 `MaxInputTokens > 262,144` 的 1M+ 模型一律将初值抬升至 `>= MaxInputTokens - 65,536`（`983,040`），抵御当前及未来一切 `256K / 512K / 768K` 云端降级；随后紧接的原厂上限夹紧会自动按各模型真实 `MaxOutputTokens` 锁定安全天花板（真机实测：64K 输出预留档达 **`983,040`**，`Gemini 4 Neon (XHigh)` 256K 输出预留档达 **`786,432`**，较 512K 暴涨 `+274K` 且不撞 1M 服务端硬墙），同时 100% 保留 `200K` 模型（Claude 等）原上限零回退，并支持原厂 / `v1` 旧补丁 / `v2` 新补丁三态无缝原位升级。
  - **Fail-Safe 模型名级数据库升级器（`src/upgrade_db_context_limit.py`）**：覆盖 `256,000` / `512,000` / `786,432` 三种 3 字节 Varint 封顶值；改用逐行 Protobuf 模型名严格校验（仅放行显式 Gemini 1M 模型，遇到 Claude / 200K 或缺失模型名行严格 Fail-Safe 跳过）。
- **输入框顶部任务条 1M 上下文护航条与防误发「存档换窗」助手（`src/agy-enhance-loader.js`，方案三默认）**：
  - **零底栏占位设计**：将 `#agy-ctx-guard` 原生嵌入输入框上方 Mission HUD 顶栏右上角（Shadow DOM 独立明暗三态配色），不占用输入框底栏宽度，纯问答无任务阶段时亦自动保底显示紧凑顶栏；点击胶囊或按钮严格拦截冒泡，绝不误折叠任务清单。
  - **水位变色、压次计数与重试去重**：实时显示 `已用K / 上限K · 压N`，50 万 Tokens 起切换琥珀提示色、65 万 Tokens 起切换朱红提醒色；降级压次统计按末次 `retryInfos` 有效用量并按 `responseId` 去重，消除重试误报。
  - **防误发「存档换窗」填词守卫**：点击仅向空输入框填入结构化交接话术（**绝不自动按回车发送**），中文输入法组字期静默不打断；已有草稿或编辑器截断时自动退回剪贴板并区分「已复制」与「复制失败」；适配真实桌面端 Lexical/ProseMirror 富文本编辑器读回校验，成功填入后提示「已填入，按回车发送」且不覆写用户剪贴板。
- **独立审验与实机测试验证**：
  - 全套 **21 项 Python 单元测试**（含 Windows `x86_64` 真实 CPU 机器码执行 34 组 37B/34B 边界与无符号溢出测试、ARM64 无符号仿真、混合/无名 DB Fail-Safe 测试、RunOnce 锁串行化与 260 字符上限守卫）与 **10 大项 Node.js Loader 沙盒测试** 100% 通过；
  - 经 Codex（`gpt-6.1-sol`）多轮独立只读审计，并在 Windows 11 `x86_64` 官方 Antigravity `v2.33.0` 桌面端完成重启后真机部署、SQLite 实写上限与桌面实景截图验收。

---

## [v3.6.5] - 2026-11-14

### 新增与优化 (Added & Changed)
- **macOS Apple Silicon (`darwin-arm64`) `v2.30.0+` / `v2.31.x+` 真机二进制布局适配与多代编译验签（`src/patch_sites.py` · `src/build_ls.py` · `src/patch_sites_macos_v36.py`）**：
  - **合入 [PR #8](https://github.com/superIEN/antigravity-enhance-suite/pull/8) `Site 23` ARM64 寄存器复用适配**：`(*TruncationDecorator).truncateIfTooLarge` 在保留指令边界与函数体内扫描的前提下支持 `3 / 4 / 5 / 6` 处 `movz` 立即数，兼容 macOS `ARM64` 循环退出分支复用寄存器产生的 `3` 处（`v2.25.0`，函数体 `1,152` B）与 `5` 处（`v2.29.0+`，函数体 `1,440` B）布局，并补充原厂、已补丁与混合态回归断言；`src/patch_sites_macos_v36.py` 补充 `~/.gemini/agy-enhance/antigravity-enhance-suite/src` 独立运行路径兜底。
  - **新增 `Site 16` 与 `Site 19` 的 `v2.30.0+` / `v2.31.x+` ARM64 候选模式**：
    - **`Site 16 ((*runningCommand).waitInBackground)`**：80 字节控制流块同步支持 `*RunCommandTool` 特性标志字段在 `+0x28`（`44a04039`）、`+0x50`（`44404139`）与 `+0x48`（`44204139`，`v2.31.0+`）三代偏移，并在补丁产物中保留对应版本的原标志加载指令，确保二次构建 100% 幂等识别；
    - **`Site 19 ((*AgentExecutor).transitionFromRunningToIdleOrClosed)`**：适配 `v2.31.0+` ARM64 下 `PostInvocationEvaluator` 结构体指针布局（`ldr x6, [sp, #0xe0]; ldrb w7, [x6, #0x1a]; tbz w7, #0, +0xb0 -> b +0xb0`），保留旧版布局兼容；
    - **`src/build_ls.py` 具名必中守卫扩容**：在 macOS `ARM64` 构建路径上显式强制要求 `Sites 5, 6, 15, 16, 19, 20, 21, 22, 23` 全部具名命中，新增 `Arm64BackgroundWakeupTests`（单测总数扩充至 15 项）。
  - **Apple Silicon 真机多版本编译与严格代码签名验证**：在 macOS `arm64` 真机上对 `2.25.0`（31 处位点）、`2.29.0`（29 处位点）与 `2.31.1`（29 处位点）原厂基线完成离线构建、Hardened Runtime + `com.apple.security.cs.allow-jit` 签名、完整 `.app` 离线克隆（精确更新 `Info.plist` `ElectronAsarIntegrity`、注入 Google Team `EQHXZ8M8AV` 库加载约束）与 `/usr/bin/codesign --verify --deep --strict` 严格验签，二次构建 SHA-256 100% 字节一致，15 项 Python 护栏单测与 9 大项 Node.js 沙盒验证全部通过。

---

## [v3.6.4] - 2026-11-14

### 新增与优化 (Added & Changed)
- **官方 Antigravity `v2.32.1`（`2.32.1-6001966350991360` · `go1.28-20261102-RC00`）全栈兼容适配与 SSH 远程窗口安全隔离（`src/patch_sites.py` · `src/build_asar.py` · `src/agy-enhance-loader.js`）**：
  - **Go 语言服务端 `Site 5` 跨包迁移追踪与 21 处位点满编对齐（`src/patch_sites.py`）**：
    - 适配官方 `v2.32.1`（新增内嵌 `run_workflow` Python 运行时，`+17.55 MB`）将原 `gateway.modelEntryToModelDetails` 迁移合并至 `codeassistclient.GatewayModelDetails`（`0x2833f11`）并将 `gateway.HydrateModelEntryDefaults` 统一收口至 `admincontrols.HydrateModelEntryDefaults`（`0x1a9302e`）的架构演进，同时在 macOS `ARM64` 分支支持任意目标寄存器 `movz/movk` 动态匹配，确保 Windows `x86_64`（21 处位点）与 macOS `ARM64`（28+ 处位点）100% 满编命中；
  - **Electron 宿主 `v2.32.1` 锚点适配与 `--agy-backend=ssh` 远程窗口零串扰边界隔离（`src/build_asar.py`）**：
    - **`ipcHandlers.js`**：适配 `v2.32.1` `getTargetHubWindow(event?.sender)` 标题栏染色锚点；在 `isTrustedAgySender` 中显式拦截 `remoteWindowSecurity.isRemoteContents`（确保 `agy:get-preferences`、`agy:update-preferences`、`agy:backup-legacy-flags` 严格限于本机窗口），同时允许 SSH 远程窗口主框架为自身窗口同步深浅色 `titleBarOverlay`，并在偏好广播时优先走 `getLocalHubWindows()`；
    - **`main.js`**：适配 `v2.32.1` `getLocalHubWindows()` + `win.loadURL(newUrl)` 端口变更锚点，确保本机 `language_server` 重启换绑端口时仅通知和重载本机 Hub 窗口，绝不误刷新 SSH 远程窗口；
    - **`utils.js`、`preload.js` & `storage.js`**：识别 `--agy-backend=ssh` / `partition` / `isRemoteWindow` 与有限容量远端 `HostStores`（`maxBytes < Infinity`），防止本机 LS 端口改写污染 SSH 隧道端口、防止远端主机存储覆盖 `_defaultStorageManager` 或被注入本机默认配置，并阻止本机 `__AGY_BRIDGE__` 与特性开关渗入远端窗口；
  - **新增 12 条 `v2.32.1` SSH 远程连接界面中文词条（`src/agy-enhance-loader.js`）**：覆盖 `Connect to SSH Host`、`SSH Hosts`、`Recent SSH Hosts`、`Choose SSH Config File`、`Stop Remote Server`、`Open Local Window`、`Disconnected from SSH Host` 等完整远程连接交互文案，保持 `REVERSE_TO_EN` 双向无损可逆；
  - **Windows 后台延迟换包守护（`DEFERRED_SWAP_SCRIPT`）句柄共享零读探测与原位升级加固（`agy_suite.py`）**：针对目标 `app.asar` 采用 Win32 `CreateFileW(DELETE)` 内核共享模式毫秒级探测（`25ms` 零磁盘读取，完整支持客户端内快速重启 `app.relaunch()` 且不受同机多套安装干扰），同时登记安装当下 `expected_live_sha256` 并以 `deferred_asar_swap.lock` 串行化替换前校验临界区，兼顾旧增强包原位升级与防误覆写保护。

---

## [v3.6.3] - 2026-11-12

### 新增与优化 (Added & Changed)
- **官方 Antigravity `v2.31.0` / `v2.31.1` / `v2.31.2`（`2.31.0-6379060755038208` · `2.31.1-6044591015723008` · `2.31.2-6470801290035200`）全栈兼容适配（`src/patch_sites.py` · `src/build_ls.py`）**：
  - **`v2.31.2` 默认模型注册表（`Gemini4Carbon`）更新核验**：核验官方 `v2.31.2` 新增 `defaultmodels.Gemini4Carbon` 并扩展 `defaultmodels.init`（`+1` / `-0` / `~1` 符号，高地址段代码顺移 `+0x1a0`、只读数据段顺移 `+0x400` 至 `0xb876988`），Electron 宿主 `dist/*.js` 字节零改动，全套 21 处二进制位点与 8 个宿主模块 100% 原生兼容并幂等通过；
  - **`v2.31.1` 凭据存储热修核验**：核验官方 `v2.31.1` 针对 `codeassistclient.(*compositeTokenStorage)` 系统凭据环（Keyring）与本地文件迁移自愈逻辑重构引发的高地址段 `+0x26e0` 代码顺移与 `.rdata` `+0x4c40` 顺移（`0xb871948 -> 0xb876588`），全套 21 处二进制位点与 8 个 Electron 宿主模块经动态 `.gopclntab` 符号定位 100% 原生兼容并幂等通过；
  - **`Site 14 (utils.IsRetryableAPIError retryableSubstrings)`**：适配官方 `v2.31.0+` 新增第 16 槽并在 Windows `x86_64` 与 macOS `ARM64` 双端全面扩充瞬态代理断流重试词表，将末槽 `'i/o timeout'` 裁剪为 `'timeout'`（覆盖 **`net/http: TLS handshake timeout`**），将槽位 `12` 裁剪为 `'timed out'`，并复用已被 `'connection'` / `'http2:'` 包含的冗余槽位 `7`、`11`、`14` 注入全小写 `'eof'`（覆盖建连期裸 `EOF`）、`'proxyconnect'`（覆盖代理切节点瞬断）与 `'deadline exceeded'`（覆盖上游响应头超时）；
  - **`Site 16 ((*runningCommand).waitInBackground)`**：适配 `v2.31.0+` 中 `*RunCommandTool` 结构体字段编译偏移从 `+0x50`（`807e5000`）调整为 `+0x48`（`807e4800`），保持非守护后台命令默认 60s 超时主动唤醒补丁完整命中；
  - **`Site 17 (codeassistclient.RefreshingTokenSource)`**：适配 `v2.31.0+` 函数扩容（`512B -> 608B`）后 Go 编译器在 `mov [rax+0x20], rcx` 与 `jmp +0xe` 之间插入 2 字节对齐 NOP `6690`（`488948206690eb0e`）的指令布局；
  - **`Site 19 ((*AgentExecutor).transitionFromRunningToIdleOrClosed)`**：适配 `v2.31.0+` 因接入 `PostInvocationEvaluator` 引发的参数封装变化（原栈布尔参数 `[rsp+0xca]` 迁入 `[rsp+0xd8]` 结构体指针 `[r8+0x1a]`，即 `4c8b8424d80000004180781a000f1f000f84cb000000 -> 4c8b8424d80000004180781a000f1f00e9cc00000090`），确保回落至 `Idle` 时无条件重启 `startMessageWatcherLocked`；
  - **Electron 宿主 8 项补丁（`src/build_asar.py`）**：全面兼容 `v2.31.0` / `v2.31.1` 内置浏览器下载审批通道（`webview:set-agent-controlled`、`webview:resolve-download`），8 大宿主模块 100% 原地通过。

---

## [v3.6.2] - 2026-11-10

### 新增与优化 (Added & Changed)
- **官方 Antigravity `v2.30.0`（Electron `41.2.1` / Chromium `146.0.7680.197`）全栈适配**：
  - **`dist/storage.js` 原生 `writeChain` 队列与 `getItemsSync()` 接口兼容（`src/build_asar.py`）**：
    - 官方 `v2.30.0` 在 `FileStorage` 中原生实装了 `this.writeChain = Promise.resolve()` 串行写入队列、`.corrupt-${Date.now()}.bak` 损坏备份恢复以及主进程启动时调用的 `getItemsSync(keys)` 同步批量读取方法；
    - `patch_storage_js` 新增对 `v2.30.0+` 原生 `writeChain` 与无参 `getItemsSync()` 的自动识别：在注入 `'contextUsageIndicatorEnabled': 'true'` 默认开关后直接保留官方完整 `StorageManager` 实现，消除因旧版正则替换导致的 `storage.getItemsSync is not a function` 启动异常，同时对 `v2.24.0–v2.29.0` 保持向下兼容。
  - **Windows 后台 WMI 延迟换包守护（`deferred_asar_swapper.py`）根因修复（`agy_suite.py`）**：
    - 修复 `DEFERRED_SWAP_SCRIPT` 与 `atomic_replace_from_file` 在 Windows 下对只读句柄 `"rb"` 调用 `os.fsync()`（`FlushFileBuffers` 要求 `"r+b"` 写权限）引发 `OSError: [Errno 9] Bad file descriptor` 导致后台换包守护进程启动即退出的缺陷；
    - 将 WMI `Win32_Process.Create` 超时放宽至 20s（确保脱离 Antigravity Job Object 挂载于 `WmiPrvSE.exe` 下），并将 `os.replace` 轮询间隔收紧至 20ms（每 40 轮低频校验一次 `task_id` 与原文件哈希），确保即使通过客户端内快速重启（`app.relaunch()`）也能在句柄释放瞬间完成 `app.asar` 原子替换。
  - **`language_server_windows_x64.exe` `v2.30.0` 结构体与栈帧编译偏移适配（`src/patch_sites.py` · `src/build_ls.py`）**：
    - **`Site 16 ((*runningCommand).waitInBackground)`**：适配 `v2.30.0` 中 `*RunCommandTool`（`rsi = [rcx]`）特性标志偏移从 `+0x28`（`807e2800`）迁移至 `+0x50`（`807e5000`）的编译变化，同时保留 `*CommandSpec`（`rbx = [rcx+0x8]`）中 `IsDaemon`（`[rbx+0x30]`）与 `NotificationTimeoutSeconds`（`[rbx+0x38]`）的 60s 默认唤醒原地 78 字节块补丁；
    - **`Site 19 ((*AgentExecutor).transitionFromRunningToIdleOrClosed)`**：适配 `v2.30.0` 栈帧扩容 `+0x10`（`0x190 -> 0x1a0`）引起的局部变量偏移变化（`[rsp+0xc9] -> [rsp+0xca]`），新增 `440fb68424ca0000004584c00f84cb000000 -> 440fb68424ca0000004584c0e9cc00000090` 候选模式；
    - **`Site 17 (codeassistclient.RefreshingTokenSource)`**：新增 `total_imm_hits == 3`（`1x movabs r8, imm64; mov [rdx+0x60], r8` + `2x movabs rcx, imm64; mov [rax+0x20], rcx`）与 `total_imm_hits == 1`（`movabs rax, imm64`）精确指令级唯一跨度校验，并在 `src/build_ls.py` 中统一调用 `locate_oauth_token_sites` 替代整函数块替换。
  - **新增 23 条 `v2.30.0` Web UI 汉化词条（`src/agy-enhance-loader.js`）**：
    - 覆盖 `v2.30.0` 新增的 `Side Question`（`侧边追问`）、`Side Questions`（`侧边追问列表`）、`Peek References`（`速览引用位置`）、`Progress Updates`（`进度动态时间线`）、`Suggested Actions`（`推荐后续操作`）及配套设置说明，保持 `REVERSE_TO_EN` 双向字典一一对应。

---

## [v3.6.1] - 2026-11-06

### 新增与优化 (Added & Changed)
- **新增 `Site 23 ((*TruncationDecorator).truncateIfTooLarge)` 单会话轨迹物理体积上限扩容（`25 MB -> 256 MB`）**：
  - 经对多模态重度会话（含大量高清 PNG/JPEG 素材与多段完整 `.mp3` 音频母带）的底层 SQLite（`steps` / `gen_metadata`）与 Go 二进制逆向取证，定位到 `google3/third_party/jetski/cortex/trajectory/decorators/decorators.(*TruncationDecorator).truncateIfTooLarge` 在 `983,040` Token 阈值之外另设有一道硬编码的 **`25 MB`（`0x01900000 = 26,214,400` Bytes）** 单会话物理体积上限：一旦未清除步骤的总字节体积突破 `25 MB`，该函数即从第 0 步起循环调用 `utils.ClearTrajectoryStep` 将旧步骤状态抹为 `CORTEX_STEP_STATUS_CLEARED (5)`，进而导致 `TrajectoryToChatMessagesToTokenLimitOrStepIndex` 遇到 `CLEARED` 断层而在 ~400k Tokens 处提前触发 `CHECKPOINT` 自动压缩；
  - 在 `src/patch_sites.py`、`src/build_ls.py` 与 `src/patch_sites_macos_v36.py` 中新增 **`Site 23`**：将 Windows `x86_64`（`cmp rax, 0x01900000`、`cmp rdx, 0x01900000`、`mov eax, 0x01900000`）与 macOS `ARM64`（`movz xN/wN, #0x190, lsl #16`）下 `(*TruncationDecorator).truncateIfTooLarge` 内的全部 `25 MB`（`0x01900000`）立即数原地升级为 **`256 MB`（`0x10000000 = 268,435,456` Bytes）**，支持混合补丁态幂等归一化与 `movabs` 指令边界防护，兼容 `v2.28.x`（4 处立即数）与 `v2.29.0+`（6 处立即数），确保多媒体重度会话与普通代码会话一样完整跑满 `983,040` Tokens 上下文窗口。

---

## [v3.6.0] - 2026-11-05

### 新增与优化 (Added & Changed)
- **官方 Antigravity `v2.29.0` 全栈深度适配与架构升级（经 Grok、Kimi、Codex、AGY 两轮多智能体交叉会诊）**：
  - **`language_server(.exe)` 二进制位点精准对齐与官方原生媒体压缩切流**：
    - 适配 Windows `x86_64` `v2.29.0` 编译偏移漂移位点：`Site 1 (net/http.(*Transport).protocols)`（`0x3688aa`）、`Site 19 ((*AgentExecutor).transitionFromRunningToIdleOrClosed)`（`0x25848ba`）、`Site 20 ((*AgentExecutor).startMessageWatcherLocked.func2)`（`0x2593fc5`）；
    - 适配 macOS Apple Silicon (`darwin-arm64`) `v2.29.0` Mach-O 全部 28 处二进制位点：对齐 `Site 1 (net/http.(*Transport).protocols)` `[x0, #0x78]` 偏移（`0x2fe768`）、`Sites 4–5 (utils.GetCheckpointConfig)` `x4` 寄存器 `256K -> 1M`（`0x13aca84` / `0x13aca90`）、`Site 13 (utils.IsRetryableAPIError)` `adrp + add` 页内偏移自适应解析（`0x13b491c`）、`Site 14` 15 槽位小写断流重试表扩展（`0xa0ab2a8`）、`Site 15 (runTaskListeners)`（`0x1f0f788`）与 `Site 16 (waitInBackground)`（`0x1f46e00`）非守护命令 60s 默认超时唤醒、`Site 21 (startMessageWatcherLocked.func2.1-range1)` `[sp, #0x48]` 栈偏移与相对 `bl` 动态还原（`0x1f96784`），以及 `Site 22 (ClampCheckpointConfigForModelInfo)` `[x0, #0xc]` 字段偏移（`0x13acffc`）；
    - 自动识别 `v2.29.0` 新增的官方原生 `media.smallerAsJPEG` / `CompressConfigFromProto` / `local.(*Backend).mediaCompressConfig` 图片重编码管线，在 `v2.29.0+` 上优雅退役旧二进制 `Sites 7–8`（保留 `v2.24–v2.28` 向下兼容与 `src/compress_tempmedia.py` 会话级历史目录防爆守护）；
    - 完整保留全部 1M（`983,040` Tokens）上下文扩窗位点（`Sites 3, 4, 5, 6, 22`），并在 `src/build_asar.py` 中使用 `write_bytes` 兼容 macOS 系统自带 Python 3.9。
  - **Electron 宿主 `BaseWindow` + `WebContentsView` (`hubWcv`) 架构适配与首屏同步预注入（`src/build_asar.py`）**：
    - 全面适配 `v2.29.0` 新增的 `getHubWindows()`、`getHubWebContents(win)` 与 `resolveHubWindowFromWebContents(wc)` 视图层封装；
    - **`patch_preload_js` 新端口首屏同步预注入**：针对每次重启后 `language_server` 切换随机端口导致 Chromium `window.localStorage` 按 Origin 归零的问题，在 `preload.js` 顶层（早于页面 `/main.js` 执行）同步写入 `REQUIRED_FLAGS`（含 `'enable-context-usage-indicator': true`、`'context-window-selector': true`）并通过 `storageAPI` 同步 `app_storage.json`；
    - **`patch_storage_js` 默认开启指示器并尊重用户开关**：在主进程 `StorageManager` 构造函数的 `this.defaults` Map 中注入 `'contextUsageIndicatorEnabled': 'true'`；
    - **`patch_utils_js` 解除 `verifyLoaderIntegrity` 自指哈希死锁**：移除因 `EXPECTED_LOADER_SHA256` 内嵌于 `utils.js` 导致的 `selfUtilsSha` 自指死锁，改为校验应用版本及回执中的 `loader_sha256` / `loader_bytes`。
  - **Windows 独占文件锁后台 WMI 自动换包守护（`agy_suite.py` · `deferred_asar_swapper.py`）**：
    - 解决在已打开的 Antigravity 窗口内执行 `install --hot-inject` 时 `resources\app.asar` 被 `Antigravity.exe` 独占锁死（`[WinError 32]`）导致重启后前端增强丢失的顽疾；
    - 通过 Windows WMI `Win32_Process.Create` 派生脱离进程树 Job Object 的无窗口守护进程，预先在 `resources\` 同目录完成候选包写入与 `fsync`，并在检测到客户端关闭释放文件锁的瞬间（`<100ms`）校验原包 SHA256 防版本漂移、执行 NTFS 元数据级原子替换 `os.replace`、清理历史 `.old.*` 残余文件并原子更新回执。
  - **官方 `v2.29.0` 原生上下文与配额指示器（`context-usage-indicator` / `context-usage-panel`）联动与 React 拆分节点零破坏汉化（`src/agy-enhance-loader.js`）**：
    - 接入原厂 `window.nativeStorage` 桥接对象并按 `Array.isArray(cf)` 规范热刷新 React `FeatureManager (Rka)` 的 `runtimeEnvironment.customFlags` 数组与 `getCache`，使官方底栏指示器在热注入与冷启动下均即时挂载；
    - 通过 CSS `body:has([data-testid="context-usage-indicator"])` 与 JS 可见性双重检测，使自建 `#agy-ctx-ring-pill` 在官方指示器挂载时零闪烁自动退让；
    - 放行 `[data-testid="context-usage-panel"]` 等面板内的 `font-mono` 文本节点翻译，并针对 React `dqc`（5 节点拆分 `120K of 983K tokens used`）与 `Spc`（2 节点拆分 `85% left`）实现单节点原地中文映射，100% 保持 React Fiber 引用零破坏。
  - **修复数据库升级器 `src/upgrade_db_context_limit.py` 的行级 200K 判定**：将 `executor_metadata` 的 `db_has_any_200k` 判定从跨行跨字段 `any(v <= 262_144)` 修正为单行全字段 `all(v <= 262_144)`，消除子配置默认值 `200,000` 对 1M 会话 `gen_metadata` 升级的误拦截。
- **社区 PR 审评与双轨可选分支归档**：新增 [《PR #4 (`v3.5.0`) 综合技术审核报告》](./docs/reviews/PR4_v3.5.0_Review_Report.md) 与 `optional/*` 分支拉取索引。

---

## [v3.4.0] - 2026-11-01

### 新增与优化 (Added & Changed)
- **macOS Apple Silicon (`darwin-arm64`) 全栈原生适配与 1M 上下文真实解锁（Sites 1–22，共 29 处二进制补丁）**：
  - **新增 `Site 22 (utils.ClampCheckpointConfigForModelInfo)`**：根治桌面端因 `applyFeatureProviderCheckpointOverrideConfig`（`0x1014a0cb8`）覆写 `MaxTokenLimit = 256,000` 导致每 ~250k 自动触发有损压缩（`<CONTEXT_SUMMARY>`）的底层顽疾；通过 9 指令 `csel w4, w5, w4, gt` 原地补丁，对 `1,048,576` 上下文模型（如 `gemini-4-argon-high`）精确解锁为 **`983,040` Tokens**（`1,048,576 - 65,536`），同时在 `w3 == 0` 与 `w3 == 256,000` 双路径下对 `200,000` 上下文模型（Claude 系列）100% 保持 **`200,000` Tokens** 零回退；
  - **macOS ARM64 `Sites 19–21` 响应式唤醒竞态根治**：移植并验证 `(*AgentExecutor).transitionFromRunningToIdleOrClosed`、`(*AgentExecutor).startMessageWatcherLocked.func2` 与 `(*AgentExecutor).startMessageWatcherLocked.func2.1-range1`（`(*AgentState).SubagentsAndTasksIdle -> 1`）三处控制流补丁；
  - **Hardened Runtime 与 `allow-jit` 签名保全**：在 `build_ls.py`、`agy_suite.py` 与 `patch_sites_macos_v36.py` 中强制携带 `--identifier language_server --options runtime --entitlements`（`com.apple.security.cs.allow-jit = true`）签名，并与 macOS `.app` 离线克隆 Google Team（`EQHXZ8M8AV`）库加载约束签名及新 inode 原子替换闭环；
  - **新增结构化 Protobuf 会话数据库无损升级器（`src/upgrade_db_context_limit.py`）**：采用递归 Protobuf Wire 语法树解析精确匹配 `executor_metadata`（`$.10.2.5`）与 `gen_metadata`（`$.1.9.10.4`），利用 `256,000`（`80 d0 0f`）与 `983,040`（`80 80 3c`）同为 3 字节 Varint 的等长性质，在 `BEGIN IMMEDIATE` 事务与 `sqlite3.backup()` 在线备份下无损将存量会话升级至 `983,040`。
- **桌面渲染增强套件（`src/agy-enhance-loader.js` · `3.6.0-macos-merged`）架构升级（经 Grok 4.7 `xhigh` `500k` 4 轮极限并发对抗审计）**：
  - **按 ID 集合差分（Set-Diff）+ 双源 1:1 归一的响应式看门狗**：以 `rec.activeBgIds` 集合差分替代纯整数计数（解决同周期一退一进 `{bg-a, bg-b} -> {bg-b, bg-c}` 漏检），通过 `rec.taskToStepMap` 将 Provider 后台任务行与运行中 `invokeSubagent` 步骤 1:1 归一为 `step:${stepIndex}`（消除 Provider 行提前消失引发的假下降沿），折叠 `backgroundTasksUpdate`/`pendingAgentMessagesUpdate` 与 `globalThis.__asu` 稀疏补丁，并在 `SendAgentMessage` 返回时核对 `rec.epoch === reqEpoch` 与 `rec.bgFinishedEdgeTs === sentEdge`；
  - **Mission HUD 看门狗可观测状态胶囊（`#m-wd`）**：在任务态势托盘顶栏右侧实时展示 `后台 N`、`等待接管`、`已接管` 三态胶囊；
  - **`WeakMap` React Fiber 缓存与 250ms HUD 合并节流**：将 DOM 节点到 Fiber 实例的查找降为 $O(1)$（含 `null` 缓存命中），并保留思考流内联单句定性摘要（含 `nextToolDesc` 上下文推导）与点击捕获展开守卫；
  - **新增会话级自适应 Base64 预算媒体守护工装（`src/compress_tempmedia.py`）**：按 `18 MB` Base64 安全天花板自动规划图片尺寸与质量，支持基于 `_bak_orig` 无损备份的二阶段自适应重编码、白底 Alpha 合成、EXIF 方向校正、`sips` 防小图放大、非图视频媒体诚实核算与 POSIX `fcntl.flock` 目录锁，根治 `.tempmediaStorage` 突破 30MB 导致的 `400 FAILED_PRECONDITION` 会话死锁。
- **AGY 防退化 Harness 四大护栏与 `ArchUnit 0.3` 强契约桥接（`guardrails/`）**：
  - **护栏 1（`read_auditor.py`）**：锁定 `transcript_full.jsonl` 唯一工具正文源，通吃三类 AGY 截断头方言，按行窗 `(L1, L2)` 独立闭合字节坐标，配合 `read_snapshots.jsonl` 实现改后旧读失效与等长改写检出，对缺失/未读 `output.txt` 执行 Fail-Closed；
  - **护栏 2（`citation_verifier.py`）**：检测 `/compact` 压缩事件并强制核验目标源码重读，执行 Python AST 与 JS 词法剥离注释/字符串后的定义级符号 + 行区间重叠核验，三维反漂移诊断 100% 捕获 `cmd_check_completion`、`ArchUnit030Tests`、`pre -> invoke`；
  - **护栏 3（`substance_verifier.py`）**：锁定 `entrypoint_registry.json`，沿 AST `Call` 与活分发注册表追踪可达性（在 Python/JS 双语种拦截 `boundSpecialistServices` 死字典旁路），通过 `run-and-attest` 生成带宿主日志 `ATTESTED_EVIDENCE_NONCE` 锚点的受控实证；
  - **护栏 4（`archunit_macos_bridge.py` & `harness_guardrails.py`）**：核验 macOS `codesign` 与规范源 SHA256，强映射读回 `objects`/`empirical_evidence`/`verdict`，反向审计独审实例自身的 `transcript_full.jsonl` 真读覆盖率，并严格分列 `technical_gate_passed` 与 `triad_complete`。

---

## [v3.3.0] - 2026-10-29

### 新增与优化 (Added & Changed)
- **官方 Antigravity `v2.27.0` 与 `v2.28.0` 全栈兼容适配**：
  - 适配 `v2.28.0` `google3/third_party/oneharness/internal/tools/tools.(*runningCommand).waitInBackground` 后台任务管理重构，新增 88 字节非守护后台命令默认 60 秒 `time.NewTimer` 超时主动唤醒补丁（Site 16），同时完整保留 `v2.24.0–v2.27.0` 的 `(*RunCommandTool).runCommand` 向下兼容分支；
  - 适配 `v2.27.0` / `v2.28.0` Electron 宿主 `dist/utils.js`、`dist/storage.js`、`dist/ipcHandlers.js` 与 `dist/main.js` 新增的 `hubWindows` 窗口管理架构（`getHubWindows()`、`getTargetHubWindow()` 与 `hubWindows.add(win)`）及 `v2.28.0` 新增的 `scriptJail` / `webviewSecurityState` / `guestDebugger` 模块（共 `1,085` 条目），向下无缝兼容 `v2.24.0–v2.26.0`；
  - 适配 `v2.27.0` 双二进制与 `v2.28.0` 单 `language_server.exe` 部署结构；
  - 将 Site 21（`startMessageWatcherLocked.func2.1-range1`）二进制匹配升级为跨版本相对 `call` 位移（`e8 <disp32>`）自适应计算，同时兼容 `v2.26.0`、`v2.27.0` 与 `v2.28.0+`。
- **长任务后台 Task / 子智能体静默唤醒失败双层根治（Sites 19–21 + 前端看门狗）**：
  - **后端 `AgentExecutor` 状态机三处补丁（Sites 19–21）**：
    - `Site 19 ((*AgentExecutor).transitionFromRunningToIdleOrClosed)`：无论上一轮是否发生瞬态错误，回落至 `Idle` 时强制重启 `messageWatcher`；
    - `Site 20 ((*AgentExecutor).startMessageWatcherLocked.func2)`：启动 `messageWatcher` 时强制立即执行首轮 `shouldWakeUp()` 检查，防止切换窗口期已入队通知漏检；
    - `Site 21 ((*AgentExecutor).startMessageWatcherLocked.func2.1-range1)`：透传全部 `Idle` 状态变更信号以唤醒 `selectgo`，彻底根治常驻监听器抢占 `NotifyCh` 导致的第 2 个及后续后台任务完成静默死锁。
  - **前端响应式唤醒看门狗（`agy-enhance-loader.js`）**：
    - 新增 `evaluateReactiveWakeupWatchdog` 与 `triggerNativeSystemWakeupRpc`，当侦测到主会话停止流式输出且存在已完成的后台任务或子智能体消息超过 `3.8s` 未唤醒时，自动通过同源 Connect-RPC 发送 `clientType: 2`（`SYSTEM_WAKEUP`）唤醒请求并附带防重入锁。

---

## [v3.2.0] - 2026-10-25

### 新增与优化 (Added & Changed)
- **流式思考呼吸提示与草稿静默收束**：
  - 保留对话流中 `思考中 · Xs`（`thinking-collapsible-trigger`）单行标题及其原生流式呼吸微光动画，隐藏右侧展开箭头与底部的长篇原模型思考草稿面板，兼顾实时呼吸反馈与纯净阅读视野。
- **工具调用明细默认收起与回合防空白保护**：
  - 将内层工具组（`tool-group-collapsible`）的底层文件读写与命令明细面板默认收起为极简灰字（`思考中…` / `正在执行…` / `查阅了文件 · 修改了文件`），仅在用户主动点击时展开；
  - 保持外层回合总容器（`worked-for-collapsible + div`）在流式运行期间完整可见，彻底消除回合运行中因外层容器被隐藏导致的整片空白现象；
  - 移除折叠行右侧拼接底层 `.py` / `.json` 文件名的冗余小尾巴。
- **底部任务态势托盘（Mission HUD）布局重构与默认单行折叠**：
  - 将挂载节点从内层输入框卡片提升至第 5 层最外框容器 `div[data-testid="agent-input-box"]` 顶部，改用原生文档流相对定位（`position: relative; margin-bottom: 8px`），彻底解决输入框粘贴截图扩展栏被遮挡或发送消息后托盘悬空的问题；
  - 将初始状态改为**默认单行折叠**（`missionHudCollapsed = true`，仅高 `30px`），平时仅展示呼吸脉冲状态灯、任务总目标概括与完成比例（`X / Y 展开 ▴`），点击后按需展开分步清单。
- **对话流异常模板净化**：
  - 针对 `[data-testid="planner-response-text"]` 增加实时净化逻辑，自动隐藏意外混入正文的子智能体通信模板与原始调试 JSON 代码块。

---

## [v3.1.0] - 2026-10-25

### 初始公开发布 (Initial Public Release)
- **Go 语言服务端（`language_server.exe`）18 项二进制补丁**：
  - HTTP/2 `PingTimeout`（`15s -> 180s`）、`KeepAlive`（`60s -> 15s`）、`ReadIdleTimeout`（`300s -> 60s`）长连接防断流；
  - 全模型 `1,000,000`（1M）上下文窗口解锁与 `GetCheckpointConfig` `200k -> 1M` 检查点截断上限提升；
  - 多模态媒体压缩阈值提升（`1MB -> 10MB`）；
  - Windows `file:///D:/...` 前导双反斜杠 `\\D:\` URI 路径修复（`fileuri.ToPath`）与终端 `CP936 -> UTF-8` 编码修正；
  - `IsRetryableAPIError` 流式断流与 15 槽位 `retryableSubstrings` 自动重试扩展（适配官方 `v2.26.0`）；
  - 非守护后台命令 60s 超时主动唤醒与 CodeAssist OAuth2 Token 提前 20 分钟刷新。
- **Electron 宿主（`app.asar`）8 模块加固**：
  - `storage.js` 串行原子写入队列、`languageServer.js` 有界进程终止与动态端口回退、`ipcHandlers.js` 单写者偏好同步服务、`utils.js` SHA-256 校验受控加载器。
- **全界面深度专业中文汉化与圆形上下文计量环**：
  - 覆盖 13 个设置分页、展开菜单 `0ms` 瞬时汉化、`设置 -> 外观` 原生语言/宽屏开关集成，以及右下角悬停/点击锁定式圆形上下文 Token 计量环。
