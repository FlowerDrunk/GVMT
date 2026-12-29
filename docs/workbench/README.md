# HuiStack 现代工作台 · 交互验收

本地分支 `feat/modern-workbench`，对照版本 [0a39367](https://github.com/FlowerDrunk/GVMT/commit/0a39367a43ea64e9a9e3efb19ee9147e21c3aeef)。在 **主题 → 界面布局 → 现代工作台** 中启用。现有用户保留已选的任务流或极简布局，首次使用默认仍为任务流。三种布局均可切回。旧版提交对话框的“提交后推送”也改为默认关闭。

**[逐页查看四个版本的截图](compare.html)** · [设计参考板](references.html) · [布局选择器](layout-picker.png) · [首次使用](empty.png)

[第一版工作台](iteration-1-home.png)和[第一版仓库页](iteration-1-diff.png)保留了独立图标栏和彩色状态标记。当前版参考 [Linear 的界面层次](https://linear.app/now/behind-the-latest-design-refresh) 与 [Zed 的 Git 面板](https://zed.dev/git)。导航与项目共用浅灰侧栏。工作台可直接选项目，状态数字跟随范围改变。进仓库后，同一位置显示仓库树。文件操作在鼠标悬停、选中或键盘聚焦时显示，宽屏 Diff 将文件名、增删统计和查看工具合为一行。

参考板可在桌面浏览器中本地打开。用左右方向键切换产品，点击图片放大，Esc 退出。第三方图片由各自官网提供，需联网查看。下方的验收图均为实际运行截图。

## 字体与颜色

在 **主题** 中选择 **默认** 和 **跟随主题**，可以看到下方的浅灰界面。已有的预设、用户字体和自定义配色会继续生效。首次启动沿用森林主题。显式选回默认主题后，重启也保留这一选择。

| 界面 | 调整前 | 调整后 |
| --- | --- | --- |
| 工作台 | [浅灰布局](iteration-2-home.png) | [分层字重和状态颜色](native-home.png) |
| 变更文件 | [整行着色](iteration-2-diff.png) | [代码等宽、行内高亮](native-diff.png) |
| 提交确认 | [旧版预览](iteration-2-preview.png) | [新版预览](native-preview.png) |
| 提交历史 | [旧版历史](iteration-2-history.png) | [新版历史](native-history.png) |
| 深色 | [旧版深色](iteration-2-dark.png) | [深灰背景和低饱和增删色](dark.png) |

工作台随应用加载 [Inter](../../public/licenses/inter.txt) 和 [JetBrains Mono](../../public/licenses/jetbrains-mono.txt) 的拉丁字符子集，共约 89 KB。中文优先使用本机 Noto Sans SC、思源黑体、苹方或微软雅黑。自定义主题可分别指定 `fontFamily` 和 `fontFamilyCode`。旧布局保留统一字体行为。

Diff 在相邻删除和新增行数相同、能找到相同前缀或后缀时标出变化的片段。纯新增、纯删除、行数不等或超过 2048 个 UTF-16 代码单元的行保留整行底色。颜色之外仍显示正负号和行号。高亮不改动补丁文本。

## 操作路径

| 场景 | 原有极简布局 | 现代工作台 |
| --- | --- | --- |
| 找到要处理的仓库 | 在仓库列表逐个查看标记，选中后看详情 | 按项目浏览表格 → 点列头排序或点状态筛选 → 点某个仓库的状态数字 |
| 看不同文件的改动 | 双击文件 → 弹窗 Diff → 关闭 → 双击下一项 | 单击文件 → 在右侧查看 → ↑ ↓ 连续切换，按需全屏 |
| 确认 Git 提交 | 打开提交对话框，再核对选中项和推送选项 | 在变更栏暂存 → 下方写信息 → Ctrl+Enter 预览完整暂存区 → 确认后只提交 |
| 确认 SVN 范围 | 进入通用提交窗口勾选文件 | 直接勾选工作副本路径，预览确认。混合库先选 Git 或 SVN |
| 后台同步 | 在当前操作的进度界面里看结果 | 勾选可见仓库 → 批量更新 → 切换仓库继续浏览 → 展开底部任务日志 |
| 切换上下文 | 切换面板可见性和标签 | Ctrl+1 至 Ctrl+5 切页面，Alt+← / → 前进后退，Ctrl+K 找仓库或命令 |

### 改造前

| 极简主界面 | 弹窗 Diff | 提交窗口 |
| --- | --- | --- |
| [![原界面](before.png)](before.png) | [![弹窗 Diff](before-diff.png)](before-diff.png) | [![原提交窗口](before-commit.png)](before-commit.png) |

原图由 Playwright 从改动前单独构建的前端捕获，使用本地临时工作副本和浏览器测试桥。对照版本保留原有默认值。

### 改造后

| 全局工作台 | 仓库与内嵌 Diff |
| --- | --- |
| [![工作台](native-home.png)](native-home.png) | [![仓库视图](native-diff.png)](native-diff.png) |
| Git 提交预览 | SVN 路径勾选 |
| [![Git 提交预览](native-preview.png)](native-preview.png) | [![SVN 勾选](native-svn.png)](native-svn.png) |
| 历史详情 | 质量检查 |
| [![历史](native-history.png)](native-history.png) | [![检查结果](native-quality.png)](native-quality.png) |
| 批量更新完成后仍在浏览其他仓库 | 快速查找 |
| [![后台任务](native-batch-result.png)](native-batch-result.png) | [![命令面板](native-palette.png)](native-palette.png) |

以上八张 `native-` 图片来自隔离测试配置的 Tauri 桌面程序。Playwright 通过 CDP 连接 Windows WebView2，截图只包含客户区。浏览器测试另有 [更新进行中](batch.png)、[深色](dark.png)、[自定义期刊主题](custom.png) 与 [150% 等效视口](scaled.png)。不同测试使用独立临时路径，文件数会随测试步骤改变。

## 实现与边界

原 `App.tsx` 在同一组件中维护可见面板、活动侧栏、Diff 弹窗、提交窗口和进度。现在顶层只在布局间切换，共享仓库、主题、设置与提示。旧界面仍沿用原面板逻辑。现代界面按需加载。

- [导航模型](../../src/components/modern/useNavigation.ts) 将页面与当前仓库、标签页、VCS 目标分开。前进后退只改变位置。文件选中项、过滤、折叠与滚动按仓库和目标保留。未发送的文本保存到本机，键包含仓库 ID、路径和 VCS。
- [状态读取](../../src/components/modern/model.ts) 将本地状态与远端检测分开，旧请求不能替换更新的快照。项目沿用首个仓库标签，没有标签时使用上级目录。顶部统计受影响的仓库数，行内显示对应变更数或可用的上游计数。
- [变更与提交](../../src/components/modern/Changes.tsx) 复用现有提交命令。Git 暂存与工作区分别读取差异，Git 预览校验分支、HEAD 和索引树。SVN 只提交勾选路径，按空深度处理目录，不递归包含子文件。提交前再次检查范围。推送是单独确认的操作。
- [任务中心](../../src/components/modern/Tasks.tsx) 最多同时处理三个仓库，同仓库串行。折叠面板保留任务。排队任务可取消，执行中的可取消任务等待命令返回，再显示实际结果。重要结果写入原操作日志。
- Tauri 沿用原数据库和 Git / SVN 工具，增加暂存、读取暂存快照及精确范围校验。混合库禁止 SVN 强制清理。现代布局的 Ctrl+K 不列出强制更新或丢弃操作。

## 验证记录

| 验证 | 结果与覆盖范围 |
| --- | --- |
| 前端构建 | `npm run build` 通过，现代工作台单独打包 |
| 原有 Playwright 用例 | 42 项通过，包括任务流、极简、布局切换、主题、仓库管理、终端入口、质量检查与提交窗口 |
| [工作副本主流程](../../tests/workbench.spec.mjs) | 14 项通过，覆盖首页定位 → Diff → 暂存 → 提交预览、失败保留、混合目标、后台更新和取消结果 |
| [切库与压力](../../tests/desktop-interactions.spec.mjs) | 6 项通过，包括乱序响应、反复切库、320 个真实未跟踪文件、冲突、工具缺失与旧设置 |
| [桌面操作](../../tests/desktop-controls.spec.mjs) | 7 项通过，覆盖折叠半选、隐藏选择隔离、多选、危险操作门槛与日志筛选 |
| [界面与焦点](../../tests/workbench-ui.spec.mjs) | 9 项通过，覆盖离线字体、行内差异与原始文本一致性、主题重启、浅深色关键文字对比度 ≥ 4.5∶1、Esc 焦点恢复、换行同步、项目筛选、过滤展开、窄栏、长分支名和空状态 |
| Playwright 总计 | **78 项通过，0 失败，0 跳过**。Chromium 三个 worker，包含 1280×720、1920×1080、900×640、1024×576 @1.25 与 853×480 @1.5 |
| [Tauri / WebView2](../../tests/native-workbench.mjs) | 通过。使用 Rust 命令读取、暂存及取消暂存，验证部分暂存、重命名、分支指纹、Git 与 SVN 预览、质量脚本、两库快进和切库 |
| Rust | `cargo build --locked` 通过。测试 47 项通过，0 失败，跳过 1 项默认忽略的 SVN XML 性能基准 |

验收使用 Windows、Node 24.17、Playwright 1.59.1、Git 2.56 和 SVN 1.15。本机使用已安装的 Chromium Headless Shell 1228。原生测试使用 WebView2。七个临时仓库包括 Git、SVN 和同目录混合库，Git 历史由本地 `main` 复制，SVN 通过本地 `file://` 服务建立。浏览器路径使用 [本地 CLI 适配器](../../tests/local-vcs.mjs) 转发文件、状态、暂存、差异和更新操作，延迟、故障与取消回执由测试控制。

### 本地复现

需安装 Git、svn、svnadmin、Node、Rust 以及 Windows Tauri 构建依赖。测试读取本地 `main` 的已有历史，需包含至少一个父提交。命令在仓库根目录运行。

```powershell
npm.cmd ci
npm.cmd run build
npx.cmd playwright install chromium
$env:HUISTACK_VCS_TESTS = "1"
npm.cmd run test:ui -- --workers=3 --reporter=list
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

可选 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指向已安装的 Chromium。仅在需要更新文档截图时设 `HUISTACK_SHOTS=1`。对照图还需将 `HUISTACK_BASELINE` 指向独立启动的改造前构建，本次使用 1421 端口。未设置时，旧布局测试直接检查当前分支的极简界面，不改写历史对照图。

原生验证需先在另一窗口运行 `npm.cmd run dev`，使用 1420 端口。下列配置将测试数据与常用桌面配置隔离，并在结束后恢复默认构建标识。

```powershell
$env:TAURI_CONFIG = '{"identifier":"com.flowerdrunk.huistack-e2e","build":{"devUrl":"http://127.0.0.1:1420"}}'
cargo build --locked --manifest-path src-tauri/Cargo.toml
node tests/native-workbench.mjs
Remove-Item Env:TAURI_CONFIG
cargo build --locked --manifest-path src-tauri/Cargo.toml
```

## 未决问题

- 本轮未执行真实提交、推送、发布、破坏性清理或真实 GitHub PR 写操作。提交失败和取消竞态通过受控响应覆盖。真实远端鉴权、服务器钩子和长时间网络中断仍需独立验收。
- 125% 和 150% 使用 Chromium 等效视口与设备像素比，未改动 Windows 系统缩放。物理多屏拖动、原生标题栏缩放仍待确认。
- 现代工作台的分支切换只开放纯 Git。原 SVN 列表的展示名与切换命令期望的 URL 尚需核对。Git 提交数依赖本地上游跟踪信息，获取远端后更准确。
- 新工作台以中文界面为主，部分新文案尚未接入全部语言。现有主题、语言设置和旧布局保留。
