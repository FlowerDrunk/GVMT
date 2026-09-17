# GVMT 界面重设计 — 工作站方向

日期：2026-09-16
状态：待评审

## 背景

GVMT 的界面经过多轮功能叠加，布局与视觉语言已经不统一。一次代码级排查（三路并行：前端引用链、Rust 模块树、文档配置一致性）后又做了一次 UI 专项审计，确认的问题分三类。

### 一、视觉层

- **界面是平的。** `styles.css` 的 `:root` 里 `--surface: #ffffff` 与 `--body-bg: #ffffff` 同值，卡片与背景没有任何色差，只能靠 1px 边框区分。这是「看起来不统一」的根因，不是配色不好看。
- **主色是单一且正确的，但按钮样式被 `!important` 锁死。** 提交按钮走 `.cmd-btn-primary`（`styles.css:1369-1374`），值就是 `var(--accent)`；`--success` 全程只用作状态指示点与 GIT 徽章的底色，不承担主按钮角色。所以色彩层次本身没问题。真正的问题是这三条规则用了 `background/color/font-weight` 三个 `!important`，重设计要调按钮外观时必须处理它。
- **存在一批死 CSS。** `.cmd-commit-btn`（`styles.css:6188-6205`）在 `src/` 内零引用，功能已被 `.cmd-btn-primary` 取代。
- **标签配色不承载语义。** `ExplorerPane.tsx:130-138` 的 `tagColor()` 是 `hash(name) % 12`。实测碰撞：`代码`/`美的`/`GIT` 同为 `#db2777`，`部署`/`测试` 同为 `#059669`，`bin`/`SVN` 同为 `#2563eb`。12 色桶配 8 个标签，按生日问题碰撞概率超过 90%。且标签改名即变色。另有 `git` 概念在全应用有 4 种不同的红（`#f05133` / `#e85d33` / `#d14836` ×2）。
- **几何 token 层只接了一半线。** `theme.tsx` 的 `THEME_STYLE_PROPS` 白名单里有完整的 `--space-*` / `--control-height-*` / `--button-*` 体系，但实际引用次数：`--radius-sm` 55 次、`--radius-md` 41 次，而 `--space-md` / `--space-sm` / `--control-height-md` **全是 0 次**。间距和控件高度全硬编码 px。用户改主题时调 `--space-md` 没有任何效果。

### 二、缺陷层

| 问题 | 位置 | 证据 |
|---|---|---|
| 工具栏状态灯恒为灰色 | `CommandBar.tsx:265` | 使用 `repo-dot ready` / `repo-dot warning`，但 `styles.css:889-893` 只定义了 `.git/.svn/.mixed/.unknown/.danger`，这两个类不存在 |
| 主区底部横向滚动条常驻 | `styles.css:1441-1453` | `.main-thread` 只写 `overflow-y:auto`，另一轴按规范自动变 `auto`；同时它是无 `grid-template-columns` 的 grid，隐式列下限 = 卡片 min-content，永不收缩 |
| 变更树第二处硬下限 | `styles.css:2005` | `.change-tree{min-width:520px}` 在变更树视图下必然顶宽右栏 |
| 远端地址用滚动条代替省略号 | `styles.css:5656-5666` | `white-space:nowrap` + `overflow-x:auto`，用户看到的「第二行」其实是 4px 高的横条 |
| 空状态三套实现，且筛选无结果与真没变更显示同一句话 | `ChangesPane.tsx:254` | `filterText.trim() ? t("changes.noMatch") : t("changes.noMatch")` 三元两分支同值，是死代码 |
| 纯图标按钮无 `aria-label` | `CommandBar.tsx:312/316/320/324/327/364` | 仅靠 `title`；图标也缺 `aria-hidden`，而同项目的 `ActivityRail.tsx:25` 写对了，做法不一致 |
| CSS 特异性打架 | `styles.css:3594` vs `5594` | `.metadata div{display:grid;gap:4px}` 压过 `.meta-row{gap:12px}`，`dt→dd` 实际 4px 而非 12px |
| `.repo-dot` 重复定义 | `styles.css:875` 与 `1169` | 后者覆盖背景为 `var(--subtle)` |

### 三、信息架构层

- **右栏标题重复。** `App.tsx:955` 的 tab 标签与 `ChangesPane.tsx:193` 的面板标题用的是**同一个 i18n key** `changes.title`，所以右栏里「变更状态」上下连着出现两次。切「评审与质量」同样重复。
- **活动栏 4 个开关作用于 3 种不同层级。** 仓库→左栏面板；文件→**主区的一张卡片**（`App.tsx:864`）；变更/评审→右栏 tab。按 VS Code 的心智模型用户会以为它们都在切左栏。而「主题」「设置」是**动作**不是开关，却与开关混在同一列。
- **仓库身份分散三处，版本号无区分。** 命令栏（`CommandBar.tsx:271`）与信息卡（`RepositorySummaryPanel.tsx:39`）读的是同一个表达式，但标签「分支 / REVISION」把**工作副本版本**与**仓库最新版本**两个不同概念塞进一个格子。用户截图里命令栏显示 `124`、信息卡显示 `r689`，两个数字并排且无说明。
- **4 张卡片可拖拽排序，收益低代价明确。** `useCardOrder.ts` 默认 4 项；代价是每张卡片顶部 16px 的隐藏拖拽把手（`.card-header-bar`，`styles.css:5519-5527`），是主区空白来源之一。

## 目标

把界面收敛到**工作站（Workstation）方向**：高信息密度、用背景灰阶分层而非卡片阴影、发丝线分区。同时修掉上面的缺陷与信息架构问题。

选这个方向的理由：GVMT 的核心使用场景是「一屏扫多个仓库、找出哪个有变更」。当前截图里九个仓库只有三个能完整显示，而主区大片空白——密度配比与真实用法相反。

## 非目标

- 不改交互模型（不做 IDE 式可拖拽分栏）
- 不新增功能
- 不动 Rust 后端的业务逻辑
- 不引入 Web 字体。中文界面继续用系统栈（Segoe UI Variable / 微软雅黑），等宽继续用 Cascadia Code。字体不换是独立决定，与本次布局配色无关

## 设计规格

### 表面与色彩

核心改动是**把三级灰阶拉开**，让层次来自背景而非边框阴影。

| Token | 亮色值 | 用途 |
|---|---|---|
| `--rail` | `#E8ECF1` | 活动栏（最暗一层） |
| `--surface-muted` | `#F2F5F8` | 侧栏、状态栏（中间层） |
| `--body-bg` | `#FFFFFF` | 内容区（最亮一层） |
| `--surface` | `#FFFFFF` | 卡片面 |
| `--line` | `#D7DDE5` | 发丝分隔线 |
| `--line-strong` | `#B9C2CE` | 输入框边框 |
| `--text` | `#14181D` | 正文 |
| `--muted` | `#58616E` | 次要文字 |
| `--subtle` | `#7E8896` | 标签、占位符 |
| `--accent` | `#2F6FEB` | 唯一强调色 |
| `--accent-hover` | `#2560D4` | |

**主色维持不变**：`--accent` 已经是唯一的主要操作色，`--success` 只做语义指示（状态点、GIT 徽章）。本次不调整这层关系，只做两件清理：

- 摘掉 `.cmd-btn-primary` 上的三个 `!important`，改为正常的层叠顺序
- 删除死规则 `.cmd-commit-btn`（`styles.css:6188-6205`）

暗色对应值在 `src/styles.css` 的 `[data-theme="dark"]` 块内定义，遵循同一套三级灰阶关系（内容区最暗、活动栏次之、卡片最亮）。

### 密度

方向 A 的密度**通过已有的 `--space-*` / `--control-height-*` token 表达**，不新增变量。这是本次改动的关键取舍：先补齐 token 接线，密度才可调。

```css
--space-xs: 4px;          /* 现值 4px，不变 */
--space-sm: 6px;          /* 现值 8px */
--space-md: 10px;         /* 现值 12px */
--space-lg: 14px;         /* 现值 16px */
--space-xl: 20px;         /* 现值 20px，不变 */
--control-height-sm: 24px;  /* 现值 30px */
--control-height-md: 27px;  /* 现值 34px */
--button-height-sm: 24px;   /* 现值 30px */
--button-height-md: 27px;   /* 现值 34px */
--radius-xs: 3px;         /* 现值 4px */
--radius-sm: 4px;         /* 现值 6px */
--radius-md: 5px;         /* 现值 6px */
--radius-lg: 8px;         /* 现值 10px */
--radius-xl: 8px;         /* 现值 10px */
--radius-pill: 999px;     /* 不变 */
--shadow: none;           /* 现值 0 1px 3px rgba(0,0,0,.05)；工作站方向不用阴影分层 */
--shadow-elevated: 0 6px 20px rgba(16,24,40,.14);  /* 仅浮层保留 */
```

**两条必须知道的效果**：

1. **`--radius-sm` / `--radius-md` 是已接线的**（分别被引用 55 与 41 次）。改这两个值会**一次性影响全应用 96 处**——这正是密度杠杆生效的方式，但意味着改完必须整屏走查，不能只看局部。
2. **间距 token 未接线**，改它们当前没有任何效果。所以「改 token 值」本身不够，必须同时做下面的接线工作。

**接线工作**：把 `styles.css` 中硬编码的间距与高度改为引用上述 token。范围限定在布局容器与控件（padding / gap / height），不逐像素重写全部 6900 行。优先级：主区、侧栏、命令栏、右栏 → 卡片 → 其余。

接线完成前，方向 A 的密度只能靠局部硬编码接近，无法整应用统一调整，主题自定义里的间距项也仍然无效。

### 排版

- 正文/列表 12px，卡片标题 13–14px，标签 10px
- 所有数字列加 `font-variant-numeric: tabular-nums`（revision、统计、日志时间）
- revision 等标识符用等宽（`--font-mono`）
- 移除 `.eyebrow` 上的 `text-transform: uppercase` 对中文无意义，且当前 4 处 eyebrow 硬编码英文（`RepositorySummaryPanel.tsx:73`、`StatusPanel.tsx:82`、`OperationPanel.tsx:127`、`FileBrowserPanel.tsx:277`），统一改走 i18n

### 标签配色

`tags` 在数据库里是**单个 `TEXT` 字段**（`models.rs:16`），不是结构化列表，因此不改存储格式，颜色在客户端管理：

- 定义 8 色调色板，色相间隔加大，且在白底上白字对比度 ≥ 4.5:1
- 颜色按**标签名**稳定映射，存 `localStorage`（key `gvmt-tag-colors`）
- 首次遇到某标签名时，从调色板中分配**当前已被占用的颜色之外**的一项；用尽后才允许复用
- 效果：同一标签名在任何仓库、任何位置都是同一颜色；不同标签名在调色板用尽前不会撞色
- 代价：标签改名会得到新颜色。这是可接受的——名字本身变了，且用户可预期

### 信息架构调整

```
活动栏（改为「一次激活一个视图」的纯导航）
  ├ 仓库 / 文件 / 变更 / 评审    四个视图开关，作用域统一
  ├ ──────────────  分隔线
  └ 主题 / 设置 / 状态灯          动作类，明确与视图开关分开

右栏（消除重复标题）
  └ ChangesPane.tsx:190-218 的 header 只删掉 .changes-header-row 里的标题按钮
    保留视图切换（平铺/树形）与筛选输入在原位；标题只由 tab 承担
    注意：该标题是个无 onClick 的空按钮，删的是重复标题兼不工作的控件

仓库身份（收敛到命令栏）
  ├ 命令栏保留：仓库名 + VCS 徽章 + 版本
  └ 信息卡去掉重复的名称与徽章，仅留路径、远端、以及拆开后的两个版本值
      工作副本   r124        ← branchOrRevision
      仓库最新   r689        ← latestSvnRevision

主区卡片（去掉拖拽，改可折叠）
  └ 4 张卡片固定顺序，各带折叠开关；移除 useCardOrder 与 .card-header-bar
```

关于命令栏与信息卡显示不同 revision：两处读的是同一表达式（`latestSvnRevisions[id] ?? branchOrRevision`），**按理不该不一致**。审计只能确认标签没有区分两个概念，未能确认运行时为何分叉。实施时需先在运行中的应用里复现，确认是同步延迟还是渲染时机问题，再决定是否需额外修复。

### 布局缺陷修复

| 修复 | 做法 |
|---|---|
| 横向滚动条 | `.main-thread` 加 `grid-template-columns: minmax(0,1fr)`；卡片内文本容器加 `min-width:0`；移除 `.change-tree{min-width:520px}` 的硬下限 |
| 远端地址 | 去掉 `overflow-x:auto` + `white-space:nowrap` 组合，改 `text-overflow: ellipsis` |
| 状态灯 | 在 CSS 中补 `.repo-dot.ready` / `.repo-dot.warning` 定义 |
| 空状态 | 统一走 `shared/EmptyState.tsx`；区分「筛选无结果」（带清除筛选动作）与「工作区无变更」两种文案；删除 `ChangesPane.tsx:254` 的死三元 |
| 图标按钮 | 补 `aria-label`，图标补 `aria-hidden` |
| 卡片间距 | 相邻卡片文字间 72px 空白（`gap:24px` + `padding:24px` + `gap:14px` 三层叠加）压缩到约 40px |
| CSS 打架 | 合并 `.metadata div` 与 `.meta-row` 的重复规则；`styles.css:1169` 的 `.repo-dot` 重复定义合并到 875 行处 |

## 实施约束

- **所有样式改动落在 `src/styles.css`**，不新增 CSS 文件（CLAUDE.md 规定）
- **保持 `THEME_STYLE_PROPS` 白名单里的变量名不变** —— 用户保存的主题 JSON 直接引用这些名字，改名会静默破坏已有主题。本次只改值，新增变量需单独评估是否加入白名单
- **`ChangeStatus` 类型不动**（CLAUDE.md 规定不得破坏向后兼容）
- **i18n 新增/修改的字符串需同时补 `zh-CN` 与 `en-US`**
- 组件目录约定不变

## 验证

1. `npx tsc --noEmit` 通过
2. `cargo check` 通过（若触及 Rust 侧）
3. `npm run build` 通过
4. `npm run test:ui` 通过 —— 注意 `tests/commit-dialog.spec.ts:109,111` 仍在 mock 已删除的命令 `list_quality_checks` / `run_quality_check`，实施时一并清理
5. **实机验证横向滚动条根除**：在运行中的应用里执行 `document.querySelector('.main-thread').scrollWidth === clientWidth`，窗口宽度分别取 1280（默认）与 900（minWidth）
6. **实机验证标签配色**：确认同一标签名在仓库列表不同条目中颜色一致，且当前 8 个标签两两不同色
7. **实机验证 revision 一致性**：切换仓库、重载仓库列表、触发一次更新，三次场景下命令栏与信息卡显示同一版本号
8. **实机验证干净状态形态**：在干净仓库与有变更仓库之间来回切换，确认卡片默认展开状态随之切换，且用户手动展开过的卡片不被覆盖
9. **实机验证落后提示条**：分别用「已同步」「落后若干版本」「无法解析版本号（Git 仓库 / 无远端）」三种仓库确认显示与隐藏分支；点「立即更新」确认走的是与工具栏「更新」相同的路径
9. **改 radius token 后整屏走查**：`--radius-sm/md` 影响全应用 96 处，逐屏确认没有元素因圆角变小而失衡（尤其是 pill 形元素与复选框）
10. 亮色与暗色两种主题下各走查一遍主界面

## 分期建议

| 期 | 内容 | 依赖 |
|---|---|---|
| 1 | 布局缺陷修复 + 信息架构调整 + revision 单一数据源修复 | 无 |
| 2 | Token 接线（间距/高度改引用 `--space-*` / `--control-height-*`）+ 三级灰阶 + 按钮 `!important` 清理 + 死 CSS 删除 | 期 1 |
| 3 | 标签配色重做 | 无，可并行 |
| 4 | 排版统一（tabnums、eyebrow 走 i18n、字号体系）+ 干净状态主区形态 | 期 2 |

期 1 与期 3 相互独立，期 2 依赖期 1 的结构稳定（否则要改两遍间距）。期 4 的干净状态形态依赖期 1 的卡片折叠机制。

## 干净状态的主区形态（已选：概览卡）

工作区干净时，主区四张卡片全展开而内容为零，会留下大片留白；同时界面里最重要的一条信息——**本地是否落后于远端**——当前根本不可见（`r124` 与 `r689` 两个数字并排，无任何说明）。

已选形态（原型变体 1「概览卡」，见 `docs/prototypes/干净状态-1-2-3.html`）：

```
工作区有变更时（现状）              工作区干净时（新形态）
  仓库信息（紧凑）                    仓库信息（展开）
  文件浏览                             ├ 路径 / 远端
  工作区状态（统计网格）               ├ 工作副本  r124
  操作记录                             ├ 仓库最新  r689
                                       └ [⚠ 落后远端 565 个版本   立即更新]
                                    最近提交（内联展开，不再是折叠项）
                                    操作记录
                                    文件浏览 / 统计网格 默认折叠
```

### 新增组件：落后提示条

一条 warn 语义的内联提示，构成要素：

- 警告图标
- 文案「落后远端 **N** 个版本」（版本数用等宽字体）
- 右侧操作按钮「立即更新」
- 颜色取 `--warning-soft` / `--warning-border` / `--warning` 体系，与「工作区干净」的成功色区分

**归属**：它属于「仓库信息」卡，因此**在有变更时同样显示**，不是干净状态的专属——用户正要提交时，知道自己落后 565 个版本尤其重要。干净时只是因卡片展开而更醒目。

**显示条件**：`latestSvnRevision` 存在、`branchOrRevision` 存在、且两者可解析为数字时，差值 > 0 才显示。SVN 与 Git 都要支持（Git 用 commit 数量不具备可比性，Git 仓库此行改为「落后 N 个提交」需要额外数据源，**本次 Git 侧不做**，仅在有可靠远端计数时显示，否则整条不渲染）。

### 展开/折叠规则

判定依据：`repositoryStatus` 存在且 `total === 0` 视为干净。

切换只改变**卡片的展开/折叠默认值**，不增删卡片、不改变用户的显式操作——用户手动展开过的卡片在本会话内保持用户的选择。

### 右栏空状态文案

干净状态下右栏空状态从「工作区没有变更」补充为带上同步信息：

```
工作区没有变更
与工作副本 r124 一致。远端已到 r689。
```

第二行只在存在落后信息时显示，否则退回原有的单行文案。

## 待实施修复：命令栏与信息卡 revision 分叉

**结构性原因已定位，但运行时尚未复现。** 两处各持一份状态，这是分叉的充分条件：

- `RepositorySummaryPanel.tsx:35` 有面板**局部 state** `latestSvnRevision`，先写自己再通过 `onLatestSvnRevision` 回调往外传
- `CommandBar.tsx:271` 读的是 App 层的 `latestSvnRevisions[id]` map
- 两者各自回退到 `selectedRepository.branchOrRevision`

面板挂载、重挂载或切换仓库时，局部 state 与 App 层 map 的更新时机不保证一致。**我未能在代码中证实这就是截图里那次分叉的直接原因**——回调正常时两者会收敛。但双状态源本身就是脆弱设计，且截图显示它们确实分叉过，因此这个修复独立成立，不依赖先复现。

实施时仍需在运行中的应用里确认一次：如果修完后仍能观察到分叉，说明还有第二处时序问题。

**修法**：合并为单一数据源。移除 `RepositorySummaryPanel` 的局部 state 与 `onLatestSvnRevision` 回调，改为从 App 层 map 读（作为 props 传入）；`svnLog` 的结果统一写入 App 层 map。

**验证**：切换仓库、重新加载仓库列表、触发一次更新后，分别确认命令栏与信息卡显示同一个版本号；连续切换三个以上仓库后再次确认。

**顺带解决**：拆开「分支 / REVISION」这个把两个概念混在一起的标签（见上文「仓库身份」）。

## 已知局限：revision 会「一致但陈旧」

**现象**：点「更新」之后，命令栏与仓库信息卡会**一起停在旧的版本号**上——两处不再分叉，但都过期。用户很容易把它读成「更新没生效」，而且合并为单一数据源之后，这种「一致」比原先的分叉更容易造成误判。

**原因**：revision 的 map（`App.tsx:191` 的 `latestSvnRevisions`）只在面板拉取日志时被写入，而更新操作直接在 Rust 侧把新 revision 落进数据库，前端 map 没有任何失效路径；`map[id] ?? branchOrRevision` 于是让两处一起停在旧值。修复前的局部 state 同样只在 svnLog 路径被写，所以这是**既有行为**，不是本次改造引入的。

**修法不是删除 map 条目**：更新流程（`src/hooks/useRepositoryStatus.ts:94-126`）只调 `loadRepositoryStatus`，前端的 `Repository` 记录（`branchOrRevision`）并不会被它刷新，删条目只会换成一个同样旧的 `branchOrRevision`——用户看到的数字纹丝不动，三行「修复」毫无效果。真正的修法是让 map 条目在更新成功后失效，或让写入 map 的 effect 跟随 `branchOrRevision` 变化重跑。

**现状**：本期不修，作为已知行为明确告知用户。上文「待实施修复」小节的验证第 3 项（触发一次更新后两处显示同一个版本号）因此只在「一致」的意义上成立，不保证「最新」。日后要修应作为独立任务，并同时更新此处与那一条验证。

## 已知取舍：折叠卡片会卸载面板

**现象**：折叠一张卡片时其内容是被**卸载**的（`CollapsibleCard` 用 `collapsed ? null : <div className="card-body">`），不是隐藏。因此再次展开时面板局部状态会重置——文件浏览的本地/远端页签与预览选择、状态面板的筛选条件都会丢失。更实质的一条：`RepositorySummaryPanel` 拉日志的 effect 依赖 `selectedRepository?.id`，重挂载会**再发一次 `svn_log`**——即每次展开「仓库信息」卡都多一个子进程，并会去抢 `lock_work_copy`。

**为什么这样取舍**：若保持挂载，折叠面板的 effect 与轮询会继续在后台跑。卸载让「看不见的部分」真正停下，是更保守的选择。代价是状态不保留。

**期 4 的依赖**：干净状态的主区形态依赖本期的折叠机制，届时需一并决定是否改为隐藏以保留状态。最小改法是把 `collapsed ? null : …` 换成对内容容器加 `hidden` 属性；代价是折叠面板的 effect 持续运行。

**现状**：本期保留卸载，记录为已知代价。
