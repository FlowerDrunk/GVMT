# HuiStack — 统一版本管理工作台

HuiStack（汇栈）是一个基于 **Tauri v2 + React + TypeScript** 的桌面 GUI 工具，为 Git 和 SVN 仓库提供统一的可视化管理体验。

## 界面预览

### 现代工作台（可选）

已有用户会沿用原布局。想试用现代工作台，可在左下角选择 **主题 → 界面布局 → 现代工作台**，也可在同一位置切回任务流或极简布局。

在工作台点击某个仓库的 **本地变更** 数字，选中文件即可在右侧查看 Diff。用 `↑` 和 `↓` 切换文件，提交信息可以留在下方继续编辑。

![现代工作台的仓库树、变更列表、提交草稿和 Git 差异预览](docs/workbench/native-diff.png)

- **Git** 先暂存需要提交的变更。勾选文件可批量暂存或取消暂存。提交包含整个暂存区，推送需要单独操作。
- **SVN** 只勾选要提交的路径，确认后直接提交到 SVN 服务器。
- **混合仓库** 先切换到 Git 或 SVN，再分别预览和确认。草稿按仓库和提交目标分别保存。

按 `Ctrl+K` 查找仓库或常用命令，按 `F5` 刷新当前页面。在提交信息框按 `Ctrl+Enter` 打开提交预览。核对文件清单后再确认，或按 `Esc` 返回编辑。

上图由 Playwright 在 Tauri 桌面窗口中截取，使用本地临时工作副本。[查看操作路径对比、截图和测试报告](docs/workbench/README.md)

### 任务流与极简布局

> 下表截图由 Playwright 使用模拟数据生成，不包含真实仓库信息。

| 任务流布局 | 极简布局 |
| :---: | :---: |
| ![任务流布局](docs/screenshots/mission-control.png) | ![极简布局](docs/screenshots/minimal.png) |
| **期刊主题** | **提交变更** |
| ![期刊主题](docs/screenshots/journal-theme.png) | ![提交变更](docs/screenshots/commit-dialog.png) |

## 功能概览

### 仓库管理
- 自动检测本地 Git / SVN 工作副本，支持混合仓库（Git + SVN 共存）
- 仓库添加、删除、刷新、信息更新
- 支持 SVN wc.db 数据库离线检测（无需 SVN 命令行工具）

### 变更管理
- 工作区状态实时刷新（Git status / SVN status）
- 文件变更可视化：新增、修改、删除、重命名、未跟踪、缺失、冲突
- 暂存区操作：暂存全部 / 取消暂存 / 单文件暂存 / 单文件取消暂存
- `.gitignore` 和 SVN `.svnignore` 忽略规则管理

### 提交流程
- 文件选择、提交信息编辑
- SVN 自动 `add` 未跟踪文件
- 任务流和极简布局下，SVN 遇到 out-of-date 时自动更新后重试，Git 可选提交后推送
- 现代工作台遇到 SVN 版本过期时保留草稿，手动更新后重新核对提交范围

### 更新与同步
- **获取远端**（`git fetch --prune`）和 **更新**（`git pull --ff-only` / `svn update`）
- **重置**（SVN `cleanup` → `revert` → `update`）— 弹窗提示风险并二次确认
- **远端检测** — 定时检测 SVN 最新 revision 或 Git 最新 commit hash，弹窗提醒
- 克隆仓库（SVN checkout 流式进度）

### Diff 与日志
- 文件 diff 查看（Git diff / SVN diff）
- 提交历史日志，点击展开查看变更文件列表与完整 diff
- 右键菜单：复制版本号

### 辅助功能
- 质量脚本：可自定义的命令列表（cmd / PowerShell），内置类型检查、编译检查、E2E 等模板
- 提交钩子：pre-commit / post-commit 自动执行质量脚本，支持单独试跑
- 操作历史记录与详情查看
- GitHub 集成（gh CLI）：PR 列表、Actions 状态、文件浏览
- 中英文双语界面
- 可自定义主题（CSS 变量 JSON 配置）
- SVN 分支/版本号显示与切换

## 下载

最新安装包见 [Releases](https://github.com/FlowerDrunk/GVMT/releases/latest)。

## 技术栈

| 层级 | 技术 |
|------|------|
| 桌面框架 | [Tauri v2](https://v2.tauri.app/) |
| 前端 | React 19 + TypeScript + Vite |
| UI 组件 | Radix UI + Tailwind CSS |
| 数据库 | SQLite（rusqlite，bundled） |
| 后端 | Rust |

## 开始使用

### 前置条件
- [Rust](https://www.rust-lang.org/) 工具链
- [Node.js](https://nodejs.org/) 18+
- （可选）Git 命令行工具
- （可选）SVN 命令行工具（SlikSVN 或 TortoiseSVN 含命令行组件）

### 开发运行
```bash
# 安装依赖
npm install

# 启动完整开发模式（前端 + Tauri 后端）
npm start

# 仅启动前端（Vite，端口 1420）
npm run dev
```

### 构建
```bash
npm run tauri build
```

### 检查与测试
```bash
npm run test:ui               # Playwright E2E 测试
npx tsc --noEmit              # TypeScript 类型检查
cd src-tauri && cargo check   # Rust 编译检查
```

## 项目结构

```
src/                      # React 前端
├── components/
│   ├── dialogs/          # 弹窗组件（提交、设置、忽略等）
│   ├── layout/           # 布局组件（命令栏、活动栏）
│   ├── modern/           # 现代工作台（项目总览、仓库视图、任务中心）
│   ├── panels/           # 面板组件（文件树、变更列表、状态摘要）
│   ├── shared/           # 共享组件（Modal、TreeView、Badge）
│   ├── ui/               # 基础 UI 组件（Button、Switch 等）
│   └── workspace/        # 工作区组件（状态栏、通知、操作面板）
├── hooks/                # 自定义 Hooks
├── lib/                  # 工具库（API、i18n、主题、常量）
└── styles.css            # 全局样式

src-tauri/                # Rust 后端
├── src/
│   ├── main.rs           # 可执行文件入口
│   ├── lib.rs            # 模块声明与命令注册
│   ├── commands.rs       # Tauri 命令入口
│   ├── command_exec.rs   # 统一子进程执行（超时、编码解码）
│   ├── git.rs            # Git 操作实现
│   ├── svn.rs            # SVN 操作实现
│   ├── svn/              # SVN 子模块
│   │   ├── cli.rs        # svn.exe 路径缓存、超时、GBK 安全解码
│   │   ├── error.rs      # E1xxxx 错误码分类
│   │   ├── lock.rs       # 工作副本互斥锁 + 仓库 PID 注册表
│   │   └── status.rs     # svn status --xml 解析
│   ├── db.rs             # SQLite 数据库操作
│   ├── models.rs         # 共享数据结构
│   ├── file_browser.rs   # 仓库文件浏览与路径校验
│   ├── ignore.rs         # .gitignore / svn:ignore 规则读写
│   ├── gh.rs             # GitHub CLI（gh）集成
│   ├── logging.rs        # tracing 日志初始化
│   ├── utils.rs          # 通用辅助（操作结果构造、时间格式化）
│   └── windows.rs        # Windows 平台适配（单实例）
├── capabilities/         # Tauri 权限配置
├── icons/                # 应用图标
└── Cargo.toml
```

## License

MIT
