# GVMT 界面重设计 · 期 1：缺陷修复与信息架构 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修掉界面里已确认的 8 个缺陷，并把活动栏、右栏、主区卡片的职责边界理顺，为后续视觉统一（期 2）铺好稳定的结构。

**Architecture:** 全部改动落在这四处 —— 样式集中在 `src/styles.css`（项目规定不新增 CSS 文件）；组件改动集中在 `App.tsx`（布局与状态编排）、`CommandBar.tsx` / `ActivityRail.tsx` / `ChangesPane.tsx` / `RepositorySummaryPanel.tsx`（各自的面板）。不动 Rust 后端，不动 `ChangeStatus` 类型。

**Tech Stack:** Tauri v2 + React 19 + TypeScript + Vite；样式为纯 CSS 自定义属性；E2E 用 Playwright（`npm run test:ui`）。

**Spec:** `docs/superpowers/specs/2026-09-16-ui-redesign-workstation-design.md`

## Global Constraints

- **所有样式写在 `src/styles.css`**，不新增 CSS 文件（CLAUDE.md 规定）
- **保持 `THEME_STYLE_PROPS` 白名单里的变量名不变**（`src/lib/theme.tsx`），本期只改值、不新增变量
- **不破坏 `ChangeStatus` 类型的向后兼容性**（CLAUDE.md 规定）
- **新增/修改的用户可见字符串必须同时补 `zh-CN` 与 `en-US`**（`src/lib/i18n.ts`）
- **前端不直接调 `invoke()`**，一律走 `src/lib/api.ts`
- **Git 命令输出路径必须带 `-c core.quotePath=false`**（本期不触及 Git 调用，仅作提醒）
- 每期结束跑：`npx tsc --noEmit`、`cargo check`（`src-tauri/`）、`npm run build`

## 关于测试

本项目**没有组件级单测框架**，只有 Playwright E2E（`tests/*.spec.ts`）与 `tsc`。所以本计划不套用「先写失败单测」的模板——对纯样式改动，写一个断言某条 CSS 计算值的单测是自欺。

每个任务的验证分两类，都在步骤里写明：
- **可自动化的**：`tsc`、`npm run build`、Playwright 断言（横向溢出、aria 属性、DOM 中不存在的元素）
- **必须人眼在浏览器里看的**：颜色、间距、视觉层级

Playwright 用例写在 `tests/ui-phase1.spec.ts`，复用现有 `tests/app.spec.ts` 的 mock Tauri bridge 写法。

---

## 文件结构

| 文件 | 职责 | 本期动作 |
|---|---|---|
| `src/styles.css` | 全部样式 | 修 `.main-thread` 网格、`.repo-dot` 补类、远端省略号、空状态样式、活动栏分隔线 |
| `src/App.tsx` | 布局编排、状态归属 | 活动栏回调、卡片折叠状态、revision 单一数据源 |
| `src/components/layout/ActivityRail.tsx` | 活动栏 | 视图开关与设置动作分组 |
| `src/components/layout/CommandBar.tsx` | 工具栏 | 状态灯类名、aria-label |
| `src/components/panels/ChangesPane.tsx` | 右栏变更面板 | 删重复标题、统一空状态 |
| `src/components/panels/RepositorySummaryPanel.tsx` | 仓库信息卡 | 去掉局部 revision state |
| `src/components/shared/DraggableCard.tsx` | 可拖拽卡片容器 | 删除 |
| `src/hooks/useCardOrder.ts` | 卡片拖拽排序 | 删除 |
| `src/components/shared/CollapsibleCard.tsx` | 可折叠卡片容器 | 新建 |
| `src/hooks/useCardCollapse.ts` | 卡片折叠状态 | 新建 |
| `src/lib/i18n.ts` | 翻译 | 新增空状态与折叠相关键 |
| `tests/ui-phase1.spec.ts` | E2E | 新建 |

---

### Task 1: 修复工具栏状态灯恒灰

**Files:**
- Modify: `src/styles.css:889-893`（`.repo-dot` 变体定义处）
- Test: `tests/ui-phase1.spec.ts`

**背景：** `CommandBar.tsx:265` 使用 `repo-dot ready` / `repo-dot warning`，但 CSS 只定义了 `.git/.svn/.mixed/.unknown/.danger`，两个类都不存在，所以状态灯永远是最基础的灰色。

- [ ] **Step 1: 写失败的 E2E 断言**

创建 `tests/ui-phase1.spec.ts`，复用 `tests/app.spec.ts` 顶部的 mock Tauri bridge 写法（`page.addInitScript` 注入 `window.__TAURI_INTERNALS__`），然后：

```ts
import { test, expect } from "@playwright/test";

test("工具栏状态灯随仓库可用性变色", async ({ page }) => {
  await page.goto("/");
  const dot = page.locator(".command-info .repo-dot").first();
  await expect(dot).toBeVisible();
  // ready 与 warning 必须解析出不同的背景色，否则说明其中一个类没定义
  const bg = await dot.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).not.toBe("rgba(0, 0, 0, 0)");
  expect(bg).not.toBe("rgb(120, 133, 150)"); // var(--subtle) = #788596，即「类不存在」时的兜底色
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `npx playwright test tests/ui-phase1.spec.ts -g "状态灯"`
Expected: FAIL —— 背景色等于 `var(--subtle)` 的解析值

- [ ] **Step 3: 补上缺失的两个类**

在 `src/styles.css` 的 `.repo-dot` 变体块内（`.repo-dot.unknown` 之后）加入：

```css
.repo-dot.ready   { background: var(--success); }
.repo-dot.warning { background: var(--warning); }
```

同时在已有的 `[data-theme="dark"] .repo-dot.*` 块（`styles.css:895-897` 附近）补同样两条，暗色下用同一组语义色即可（`--success` / `--warning` 在暗色块里已有定义）：

```css
[data-theme="dark"] .repo-dot.ready   { background: var(--success); }
[data-theme="dark"] .repo-dot.warning { background: var(--warning); }
```

- [ ] **Step 4: 运行，确认通过**

Run: `npx playwright test tests/ui-phase1.spec.ts -g "状态灯"`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/styles.css tests/ui-phase1.spec.ts
git commit -m "fix(ui): 补上 repo-dot 缺失的 ready/warning 变体，状态灯不再恒灰"
```

---

### Task 2: 根除主区横向滚动条

**Files:**
- Modify: `src/styles.css:1441-1453`（`.main-thread`）、`src/styles.css:2003-2007`（`.change-tree`）
- Test: `tests/ui-phase1.spec.ts`

**背景：** `.main-thread` 是 `display:grid` 且没有 `grid-template-columns`，隐式列按 `auto` 计算，下限是各卡片的 `min-content`——永不收缩，只会顶宽。同时它只写了 `overflow-y:auto`，另一轴按 CSS Overflow 规范自动变 `auto`，于是出现横向滚动条。第二处硬下限是 `.change-tree{min-width:520px}`。

- [ ] **Step 1: 写失败的 E2E 断言**

追加到 `tests/ui-phase1.spec.ts`：

```ts
test("主区不出现横向滚动条", async ({ page }) => {
  await page.goto("/");
  const main = page.locator(".main-thread");
  await expect(main).toBeVisible();
  const overflow = await main.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `npx playwright test tests/ui-phase1.spec.ts -g "横向滚动条"`
Expected: FAIL —— `scrollWidth > clientWidth`

- [ ] **Step 3: 固定网格列**

改 `src/styles.css` 的 `.main-thread`（1441 行起），在 `display: grid;` 之后加一行：

```css
  grid-template-columns: minmax(0, 1fr);
```

- [ ] **Step 4: 移除变更树的硬下限**

改 `src/styles.css:2005`，把 `.change-tree` 的固定下限换成可收缩的写法：

```css
  min-width: 0;
```

（该规则原本是 `min-width: 520px;`，作用是让树形视图横向铺开。改为 `min-width: 0` 后树的宽度由容器决定，行内文本仍靠各自的省略号处理。）

- [ ] **Step 5: 给卡片内的文本容器加 min-width: 0**

`src/styles.css` 中 `.repository-summary-body`、`.changes-header`、`.commit-file-group` 等 flex 容器内的直接文本子项，逐个确认有 `min-width: 0` 或 `overflow: hidden`。最低限度补上：

```css
.main-thread > * { min-width: 0; }
```

- [ ] **Step 6: 运行，确认通过**

Run: `npx playwright test tests/ui-phase1.spec.ts -g "横向滚动条"`
Expected: PASS

- [ ] **Step 7: 人工确认窄窗口**

`npm run dev`，把窗口拖到最小宽度（`tauri.conf.json` 的 `minWidth: 900`），确认主区底部无横条、右侧内容不被裁切。

- [ ] **Step 8: 提交**

```bash
git add src/styles.css tests/ui-phase1.spec.ts
git commit -m "fix(ui): 主区网格改 minmax(0,1fr)，根除常驻横向滚动条"
```

---

### Task 3: 远端地址改用省略号

**Files:**
- Modify: `src/styles.css:5656-5666`（`.remote-url-text`）
- Modify: `src/components/panels/RepositorySummaryPanel.tsx:87-90`

**背景：** `.remote-url-text` 是 `overflow-x:auto` + `white-space:nowrap`，用户看到的「第二行」其实是那条 4px 高的内嵌滚动条，不是换行。

- [ ] **Step 1: 改为省略号截断**

把 `src/styles.css` 的 `.remote-url-text` 规则整体替换为：

```css
.remote-url-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
```

并删除紧随其后的 `.remote-url-text::-webkit-scrollbar { height: 4px; }` 整条规则（作用域对象已不存在）。

- [ ] **Step 2: 给复制按钮补 aria-label**

`RepositorySummaryPanel.tsx` 中远端行的复制按钮补上可访问名（若已有则跳过）：

```tsx
<button className="icon-button" type="button" aria-label={t("review.copyRemote")} title={t("review.copyRemote")}>
```

- [ ] **Step 3: 补 i18n**

`src/lib/i18n.ts` 的 `zh-CN` 与 `en-US` 两块各加：

```
"review.copyRemote": "复制远端地址",   // zh-CN
"review.copyRemote": "Copy remote URL", // en-US
```

同时在文件顶部的字符串联合类型里加入 `| "review.copyRemote"`。

- [ ] **Step 4: 类型检查**

Run: `npx tsc --noEmit`
Expected: 无错误（i18n 键是联合类型，漏加会在这里报错）

- [ ] **Step 5: 人工确认**

`npm run dev`，选中一个远端地址较长的仓库（如 `海尔-代码`），确认地址以 `…` 结尾，行高与其他行一致，没有那条 4px 的横条。

- [ ] **Step 6: 提交**

```bash
git add src/styles.css src/components/panels/RepositorySummaryPanel.tsx src/lib/i18n.ts
git commit -m "fix(ui): 远端地址改省略号截断，去掉伪装成换行的内嵌滚动条"
```

---

### Task 4: 纯图标按钮补可访问名

**Files:**
- Modify: `src/components/layout/CommandBar.tsx:311-330, 364-366`

**背景：** 工具栏 5 个纯图标按钮只有 `title`，没有 `aria-label`；图标本身也缺 `aria-hidden`。同项目的 `ActivityRail.tsx:25` 写对了，做法不一致。

- [ ] **Step 1: 写失败的 E2E 断言**

追加到 `tests/ui-phase1.spec.ts`：

```ts
test("工具栏图标按钮都有可访问名", async ({ page }) => {
  await page.goto("/");
  const buttons = page.locator(".command-bar button").filter({ has: page.locator("svg") });
  const n = await buttons.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const name = await buttons.nth(i).evaluate((el) =>
      el.getAttribute("aria-label") || (el.textContent || "").trim()
    );
    expect(name).toBeTruthy();
  }
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `npx playwright test tests/ui-phase1.spec.ts -g "可访问名"`
Expected: FAIL —— 至少一个按钮既无 `aria-label` 也无文本

- [ ] **Step 3: 补 aria-label 与 aria-hidden**

`CommandBar.tsx` 中 5 个图标按钮（刷新 312 / 日志 316、320 / 忽略 324 / 打开文件夹 327 / 设置 364）逐个补 `aria-label`，取值用已有的 i18n 键；其中 316 与 320 若功能重复，合并为一个按钮。图标 SVG 补 `aria-hidden="true"`。

示例（刷新按钮）：

```tsx
<button className="cmd-btn cmd-icon-only" type="button" onClick={onRefresh} aria-label={t("command.refreshStatus")} title={t("command.refreshStatus")}>
  <RefreshIcon aria-hidden="true" />
</button>
```

- [ ] **Step 4: 图标组件支持透传 aria-hidden**

`CommandBar.tsx:34-44` 的图标函数签名改为 `({ "aria-hidden": hidden }: { "aria-hidden"?: boolean }) => (...)`，并把 `hidden` 落到 `<svg aria-hidden={hidden}>` 上。若嫌繁琐，也可直接在函数内把 `<svg aria-hidden="true">` 写死——这些图标在任何使用位置都不承载语义。

采用后者（更简单）：

```tsx
function RefreshIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">…</svg>;
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `npx playwright test tests/ui-phase1.spec.ts -g "可访问名"`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add src/components/layout/CommandBar.tsx tests/ui-phase1.spec.ts
git commit -m "a11y(ui): 工具栏图标按钮补 aria-label，图标补 aria-hidden"
```

---

### Task 5: 右栏去掉重复标题

**Files:**
- Modify: `src/components/panels/ChangesPane.tsx:190-218`
- Modify: `src/styles.css`（`.changes-header-row` 相关）

**背景：** `App.tsx:955` 的 tab 标签与 `ChangesPane.tsx:193` 的标题用的是同一个 i18n key `changes.title`，右栏里「变更状态」上下连着出现两次。且那个标题是个**没有任何 `onClick` 的空按钮**——既重复又不工作。

- [ ] **Step 1: 写失败的 E2E 断言**

追加到 `tests/ui-phase1.spec.ts`：

```ts
test("右栏内不重复渲染面板标题", async ({ page }) => {
  await page.goto("/");
  // 面板内部不应再有自己的标题元素，标题只由 tab 承担
  await expect(page.locator(".changes-title")).toHaveCount(0);
});
```

（不用 `getByText("变更状态")` 做全局计数：页面其他位置若出现同名字符串——tooltip、aria-label、仓库名——会误报。断言元素不存在，检验的是同一件事且不受影响。）

- [ ] **Step 2: 运行，确认失败**

Run: `npx playwright test tests/ui-phase1.spec.ts -g "重复渲染面板标题"`
Expected: FAIL —— `.changes-title` 计数为 1

- [ ] **Step 3: 删掉标题按钮，保留视图切换与筛选**

把 `ChangesPane.tsx:190-218` 的 header 改为（删除 `.changes-title` 按钮，`.changes-header-row` 内只剩视图切换）：

```tsx
<header className="changes-header">
  <div className="changes-header-row">
    <div className="view-toggle">
      <button
        className={`view-toggle-btn ${viewMode === "flat" ? "active" : ""}`}
        onClick={() => setViewMode("flat")}
        aria-label={t("changes.flatView")}
        title={t("changes.flatView")}
      >
        <FlatViewIcon />
      </button>
      <button
        className={`view-toggle-btn ${viewMode === "tree" ? "active" : ""}`}
        onClick={() => setViewMode("tree")}
        aria-label={t("changes.treeView")}
        title={t("changes.treeView")}
      >
        <TreeViewIcon />
      </button>
    </div>
  </div>
  <input
    placeholder={t("changes.filter")}
    aria-label={t("changes.filter")}
    value={filterText}
    onChange={(event) => handleFilterChange(event.currentTarget.value)}
  />
</header>
```

- [ ] **Step 4: 调整对应样式**

`src/styles.css` 中 `.changes-header-row` 原本用 `justify-content: space-between` 让标题与视图切换分居两端；标题删除后改为右对齐：

```css
.changes-header-row { justify-content: flex-end; }
```

删掉 `.changes-title` 规则（该选择器已无使用者）。

- [ ] **Step 5: 运行，确认通过**

Run: `npx playwright test tests/ui-phase1.spec.ts -g "重复渲染面板标题"`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add src/components/panels/ChangesPane.tsx src/styles.css tests/ui-phase1.spec.ts
git commit -m "fix(ui): 右栏删掉与 tab 重复的标题（该控件原本也无点击处理）"
```

---

### Task 6: 统一空状态并删除死代码

**Files:**
- Modify: `src/components/panels/ChangesPane.tsx:250-305`
- Modify: `src/styles.css`（`.changes-empty` 相关）
- Modify: `src/lib/i18n.ts`

**背景：** 三个空状态分支都是裸 `<p>`；且 `filterText.trim() ? t("changes.noMatch") : t("changes.noMatch")` 三元两分支值相同，是死代码。「筛选无结果」与「仓库本身没变更」显示同一句话，用户无法区分。

- [ ] **Step 1: 补 i18n 键**

`src/lib/i18n.ts` 顶部联合类型加三个键，两块翻译各补对应值：

```
| "changes.emptyClean"
| "changes.emptyCleanHint"
| "changes.emptyNoMatch"
```

```ts
// zh-CN
"changes.emptyClean": "工作区没有变更",
"changes.emptyCleanHint": "这里会列出改动的文件。",
"changes.emptyNoMatch": "没有匹配的文件",

// en-US
"changes.emptyClean": "Working copy is clean",
"changes.emptyCleanHint": "Changed files will be listed here.",
"changes.emptyNoMatch": "No matching files",
```

- [ ] **Step 2: 替换三个分支为 EmptyState**

`ChangesPane.tsx` 的渲染分支改为：

```tsx
{changedFiles.length > 0 ? (
  /* …原有 flat / tree 分支不变… */
) : repositoryStatus ? (
  <EmptyState title={t("changes.emptyClean")} description={t("changes.emptyCleanHint")} compact />
) : (
  <EmptyState title={t("changes.notRefreshed")} description={t("changes.emptyCleanHint")} compact />
)}
```

筛选无结果的分支（在 `filteredGroups.length === 0` 处）改为：

```tsx
<EmptyState title={t("changes.emptyNoMatch")} description={t("changes.filter")} compact />
```

- [ ] **Step 3: 引入 EmptyState**

在 `ChangesPane.tsx` 顶部加：

```tsx
import { EmptyState } from "../shared/EmptyState";
```

确认 `EmptyState` 的 props 为 `{ title: string; description: string; compact?: boolean }`（已确认，见 `src/components/shared/EmptyState.tsx`）。

- [ ] **Step 4: 删除不再使用的样式**

`src/styles.css` 中 `.changes-empty` 与 `.changes-empty p` 两条规则若已无使用者则删除；若 `.changes-empty` 仍被其他分支引用则保留。删除前先 grep 确认：

Run: `grep -rn "changes-empty" src/`
Expected: 只剩将要删除的那几处

- [ ] **Step 5: 类型检查与构建**

Run: `npx tsc --noEmit && npm run build`
Expected: 均通过（i18n 键漏加会在 tsc 阶段报错）

- [ ] **Step 6: 人工确认**

`npm run dev`：① 干净仓库 → 显示「工作区没有变更」；② 在筛选框输入一个不存在的字符串 → 显示「没有匹配的文件」。两者文案必须不同。

- [ ] **Step 7: 提交**

```bash
git add src/components/panels/ChangesPane.tsx src/styles.css src/lib/i18n.ts
git commit -m "fix(ui): 右栏空状态统一走 EmptyState，区分筛选无结果与仓库无变更"
```

---

### Task 7: revision 改为单一数据源

**Files:**
- Modify: `src/components/panels/RepositorySummaryPanel.tsx:13, 35-65, 92-93`
- Modify: `src/App.tsx`（传入 `latestSvnRevisions`，移除 `onLatestSvnRevision` 中转）
- Modify: `src/components/layout/CommandBar.tsx:237, 271`

**Interfaces:**
- Produces: `RepositorySummaryPanel` 新增 prop `latestSvnRevision?: string | null`（从 App 层 map 取值），移除 prop `onLatestSvnRevision`
- Consumes: App 层已有的 `latestSvnRevisions: Record<number, string>` 状态与 `setLatestSvnRevisions`

**背景：** 面板持有局部 state `latestSvnRevision`，先写自己再用回调往 App 层传；命令栏读的是 App 层 map。两个状态源，会分叉（用户截图里命令栏 `124`、信息卡 `r689`）。

- [ ] **Step 1: 确认 App 层已有 map**

Run: `grep -n "latestSvnRevisions" src/App.tsx src/components/layout/CommandBar.tsx`
Expected: 找到 App 层的 `latestSvnRevisions` state 与 `setLatestSvnRevisions`，以及 `CommandBar` 的 `latestSvnRevisions` prop

- [ ] **Step 2: 删除面板的局部 state**

`RepositorySummaryPanel.tsx` 中删除：

```tsx
const [latestSvnRevision, setLatestSvnRevision] = useState<string | null>(null);
```

以及 `updateRevision` 函数。`displayRevision` 改为直接读 prop：

```tsx
const displayRevision = latestSvnRevision ?? selectedRepository?.branchOrRevision ?? null;
```

其中 `latestSvnRevision` 现在是 props 解构出来的。props 接口里把 `onLatestSvnRevision?: (repoId: number, revision: string) => void;` 换成 `latestSvnRevision?: string | null;`。

- [ ] **Step 3: svnLog 结果直接写 App 层**

面板内两处 `updateRevision(...)` 调用点（Git 分支约 55 行、SVN 分支约 65 行）改为调用新 prop：

```tsx
onResolveRevision?: (repoId: number, revision: string) => void;
// 调用处
if (logs.length > 0) onResolveRevision?.(selectedRepository.id, `r${logs[0].revision}`);
```

- [ ] **Step 4: App.tsx 接线**

在 `<RepositorySummaryPanel>` 处传入：

```tsx
latestSvnRevision={repo.selectedRepository ? latestSvnRevisions[repo.selectedRepository.id] ?? null : null}
onResolveRevision={(repoId, revision) =>
  setLatestSvnRevisions((prev) => ({ ...prev, [repoId]: revision }))
}
```

两个 prop 名与 Step 2、Step 3 中定义的一致，替换掉原来的 `onLatestSvnRevision`。

- [ ] **Step 5: 类型检查**

Run: `npx tsc --noEmit`
Expected: 通过。若报 `onLatestSvnRevision` 不存在，说明 App.tsx 处的旧 prop 未替换干净。

- [ ] **Step 6: 人工验证一致性**

`npm run dev`，连续切换 4 个以上仓库，每次确认**命令栏与信息卡显示同一个版本号**；再触发一次「更新」后确认两处同步变化。

- [ ] **Step 7: 提交**

```bash
git add src/components/panels/RepositorySummaryPanel.tsx src/App.tsx src/components/layout/CommandBar.tsx
git commit -m "fix(ui): revision 合并为单一数据源，命令栏与信息卡不再分叉"
```

---

### Task 8: 活动栏按职责分组

**Files:**
- Modify: `src/components/layout/ActivityRail.tsx:85-150`
- Modify: `src/styles.css`（`.rail-nav` 相关）
- Modify: `src/lib/i18n.ts`

**背景：** 4 个视图开关（仓库/文件/变更/评审）与 2 个动作（主题/设置）混在同一列，且其中「文件」开关控制的是**主区的一张卡片**而非面板，与其余三个作用域不同。

- [ ] **Step 1: 补 i18n 键**

`src/lib/i18n.ts` 加 `| "activity.theme"`，并补两块值：`"主题"` / `"Theme"`。把 `ActivityRail.tsx` 中硬编码的 `title="打开主题设置"` 与 `<small>主题</small>` 换成 `t("activity.theme")`。

- [ ] **Step 2: 拆成两组**

`ActivityRail.tsx` 的 `<nav className="rail-nav">` 内，把现有的六个按钮拆成两个容器，中间插入分隔元素：

```tsx
<nav className="rail-nav">
  <div className="rail-group">
    {/* 仓库 / 文件 / 变更 / 评审 四个开关，原样保留 */}
  </div>
  <div className="rail-divider" role="separator" />
  <div className="rail-group">
    {/* 主题 / 设置 两个动作按钮 */}
  </div>
</nav>
```

- [ ] **Step 3: 补样式**

`src/styles.css` 新增：

```css
.rail-group { display: flex; flex-direction: column; align-items: center; gap: 2px; width: 100%; }
.rail-divider { width: 20px; height: 1px; background: var(--line); margin: 6px 0; flex: none; }
```

并确认 `.rail-nav` 自身改为 `display: flex; flex-direction: column; align-items: center; gap: 0; width: 100%;`（原本的 `gap` 由两个 `.rail-group` 接管）。

- [ ] **Step 4: 给动作按钮补 aria-pressed 语义修正**

主题与设置是动作不是开关，`aria-pressed` 对它们无意义。确认这两个按钮**没有** `aria-pressed`（当前主题按钮写的是 `aria-pressed={false}`，属误用，删掉该属性）。

- [ ] **Step 5: 类型检查与人工确认**

Run: `npx tsc --noEmit`

`npm run dev`：确认活动栏里分隔线出现在「评审」与「主题」之间；点击四个视图开关仍分别切换对应区域；主题与设置仍能打开各自面板。

- [ ] **Step 6: 提交**

```bash
git add src/components/layout/ActivityRail.tsx src/styles.css src/lib/i18n.ts
git commit -m "refactor(ui): 活动栏按视图开关与设置动作分组，主题文案走 i18n"
```

---

### Task 9: 卡片由拖拽排序改为可折叠

**Files:**
- Delete: `src/hooks/useCardOrder.ts`
- Delete: `src/components/shared/DraggableCard.tsx`
- Create: `src/components/shared/CollapsibleCard.tsx`
- Modify: `src/App.tsx:847-947`（卡片渲染）
- Modify: `src/styles.css`（`.card-header-bar`、`.draggable-card` 相关）

**Interfaces:**
- Produces: `CollapsibleCard` props —— `{ cardId: string; title: string; collapsed: boolean; onToggle: (id: string) => void; children: ReactNode }`
- Produces: `useCardCollapse(): { collapsed: Record<string, boolean>; toggle: (id: string) => void }`

**背景：** 4 张卡片做拖拽排序收益很低，代价是每张卡片顶部 16px 的隐藏拖拽把手（`.card-header-bar`，`styles.css:5519-5527`），是主区空白来源之一。

- [ ] **Step 1: 新建折叠 hook**

创建 `src/hooks/useCardCollapse.ts`：

```tsx
import { useCallback, useState } from "react";

export const CARD_IDS = ["repo-summary", "file-browser", "status", "operation"] as const;
export type CardId = (typeof CARD_IDS)[number];

export function useCardCollapse() {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggle = useCallback((id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const setCollapsedFor = useCallback((id: string, value: boolean) => {
    setCollapsed((prev) => ({ ...prev, [id]: value }));
  }, []);

  return { collapsed, toggle, setCollapsedFor };
}
```

- [ ] **Step 2: 新建可折叠卡片**

创建 `src/components/shared/CollapsibleCard.tsx`：

```tsx
import type { ReactNode } from "react";

export function CollapsibleCard({
  cardId,
  title,
  collapsed,
  onToggle,
  children,
}: {
  cardId: string;
  title: string;
  collapsed: boolean;
  onToggle: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="collapsible-card" data-card-id={cardId}>
      <button
        className="card-collapse-toggle"
        type="button"
        onClick={() => onToggle(cardId)}
        aria-expanded={!collapsed}
        aria-label={title}
      >
        <svg
          className={`card-chevron ${collapsed ? "collapsed" : ""}`}
          width="11" height="11" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2.5" aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
        <span>{title}</span>
      </button>
      {collapsed ? null : <div className="card-body">{children}</div>}
    </div>
  );
}
```

- [ ] **Step 3: 补样式**

`src/styles.css` 新增（并删除 `.card-header-bar`、`.draggable-card` 相关规则）：

```css
.collapsible-card { display: flex; flex-direction: column; min-width: 0; }
.card-collapse-toggle {
  display: flex; align-items: center; gap: 6px;
  width: 100%; padding: 6px 2px; border: 0; background: transparent;
  color: var(--muted); font: inherit; font-size: 12px; font-weight: 600;
  cursor: pointer; text-align: left;
}
.card-collapse-toggle:hover { color: var(--text); }
.card-chevron { transition: transform .15s; flex: none; }
.card-chevron.collapsed { transform: rotate(-90deg); }
.card-body { min-width: 0; }
```

- [ ] **Step 4: 改 App.tsx 的渲染循环**

在 `src/App.tsx` 顶部补两个 import（`Translator` 来自 `src/lib/i18n.ts`，该文件已导出此类型，`App.tsx` 中现有代码有用到）：

```tsx
import { CARD_IDS, useCardCollapse, type CardId } from "./hooks/useCardCollapse";
import { CollapsibleCard } from "./components/shared/CollapsibleCard";
import type { Translator } from "./lib/i18n";
```

把 `App.tsx:847` 起的 `cardOrder.order.map(...)` 换成固定顺序：

```tsx
{CARD_IDS.map((cardId) => {
  if (cardId === "file-browser" && !visibleSections.files) return null;
  const content = (() => { /* 原有 switch 内容不变 */ })();
  if (!content) return null;
  return (
    <CollapsibleCard
      key={cardId}
      cardId={cardId}
      title={cardTitle(cardId, t)}
      collapsed={collapse.collapsed[cardId] ?? false}
      onToggle={collapse.toggle}
    >
      {content}
    </CollapsibleCard>
  );
})}
```

`cardTitle` 是加在 `App.tsx` 文件末尾的小工具函数，返回各卡片的 i18n 标题：

```tsx
function cardTitle(id: CardId, t: Translator): string {
  switch (id) {
    case "repo-summary": return t("review.repoInfo");
    case "file-browser": return t("browser.title");
    case "status": return t("status.workspaceStatus");
    case "operation": return t("operation.recent");
  }
}
```

`CardId` 是四个字面量的联合类型，四支 case 已穷尽，无需 `default`——若新增卡片而忘了补 case，`tsc` 会在 `return` 缺返回值的检查里报错。

四个键名均已核对存在于现有代码：`browser.title`（`FileBrowserPanel.tsx:278`）、`status.workspaceStatus`（`StatusPanel.tsx:83`）、`review.repoInfo`（`RepositorySummaryPanel.tsx:74`）、`operation.recent`（`OperationPanel.tsx:128`）。

- [ ] **Step 5: 删除旧实现**

```bash
git rm src/hooks/useCardOrder.ts src/components/shared/DraggableCard.tsx
```

移除 `App.tsx` 中对二者的 import 与 `const cardOrder = useCardOrder();`，改为 `const collapse = useCardCollapse();`。

- [ ] **Step 6: 清理 localStorage 残留键**

`App.tsx` 或 `main.tsx` 中加一次性清理（`useCardOrder` 用过的 `gvmt-card-order`）：

```tsx
useEffect(() => { localStorage.removeItem("gvmt-card-order"); }, []);
```

- [ ] **Step 7: 冲突检查**

Run: `grep -rn "useCardOrder\|DraggableCard\|card-header-bar\|draggable-card" src/`
Expected: 无输出

- [ ] **Step 8: 类型检查与构建**

Run: `npx tsc --noEmit && npm run build`
Expected: 均通过

- [ ] **Step 9: 人工确认**

`npm run dev`：四张卡片的标题行有折叠箭头；点击各自折叠/展开；折叠状态在当前会话内保持；卡片顶部不再有无法解释的空白。

- [ ] **Step 10: 提交**

```bash
git add -A
git commit -m "refactor(ui): 主区卡片去拖拽改折叠，移除 16px 隐藏拖拽把手"
```

---

### Task 10: 清理测试里已删除命令的 mock

**Files:**
- Modify: `tests/commit-dialog.spec.ts:109, 111`

**背景：** 用例仍在 mock `list_quality_checks` 与 `run_quality_check` 两个后端命令，但它们在 2026-05-21 的重构中已随 `src-tauri/src/quality.rs` 一并删除。现有 mock 会静默落进 `default` 分支，测试因此没有真正覆盖提交流程。

- [ ] **Step 1: 确认命令确已不存在**

Run: `grep -rn "list_quality_checks\|run_quality_check" src-tauri/src/ src/`
Expected: 无输出（仅测试文件里有）

- [ ] **Step 2: 换成现行命令**

`tests/commit-dialog.spec.ts:109, 111` 的两个 `case` 替换为现行命令（对照 `src-tauri/src/lib.rs:62-77` 的注册列表）：

```ts
case "get_quality_scripts":
  return [];
case "get_commit_hooks":
  return { repositoryId: params.id, hooks: [] };
```

- [ ] **Step 3: 运行测试**

Run: `npm run test:ui`
Expected: 全部通过

- [ ] **Step 4: 提交**

```bash
git add tests/commit-dialog.spec.ts
git commit -m "test: 提交对话框用例改用现行质量脚本命令，移除已删除命令的 mock"
```

---

### Task 11: CSS 规则去重与特异性修复

**Files:**
- Modify: `src/styles.css:3594-3615`（`.metadata div` 等）
- Modify: `src/styles.css:5594-5601`（`.meta-row`）
- Modify: `src/styles.css:875-893` 与 `1169-1174`（`.repo-dot` 两处定义）

**背景：** 两处规则互相打架或重复：

1. `.metadata div{display:grid;gap:4px}`（特异性 0,1,1）压过了后来的 `.meta-row{gap:12px}`，导致仓库信息卡里 `dt→dd` 的实际档距是 4px 而不是设计意图的 12px。改动任一处都会让效果静默反转。
2. `.repo-dot` 在 `styles.css:875` 和 `1169` 各定义一次，后者把背景覆盖为 `var(--subtle)`，前者声明的 `margin-top: 5px` 仍在多行条目下生效。两处并存，改一处不生效。

- [ ] **Step 1: 确认当前的覆盖关系**

Run: `grep -n "\.metadata div\|\.meta-row\|^\.repo-dot" src/styles.css`
Expected: 列出四组规则的行号，确认与上述描述一致

- [ ] **Step 2: 合并 .repo-dot 的两处定义**

把 `styles.css:1169-1174` 中 `.repo-dot` 独有的声明（背景色覆盖）合并进 `875` 的基础规则，删除 `1169` 处重复的整块。合并后基础规则形如：

```css
.repo-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-pill);
  background: var(--subtle);
  margin-top: 5px;
  flex: none;
}
```

（具体以两处现有声明为准，`margin-top` 与 `width/height` 取并集，`background` 以 `1169` 处的值为准，因为它是当前实际生效的那个。）

- [ ] **Step 3: 消除 .metadata div 与 .meta-row 的冲突**

`styles.css:3594` 附近的 `.metadata div{...}` 规则，把其中的 `gap` 声明移除（布局仍保留），让档距只由 `.meta-row` 决定：

```css
.metadata div { display: grid; min-width: 0; }
```

- [ ] **Step 4: 人工确认档距**

`npm run dev`，看仓库信息卡的「路径 / 远端 / 分支」三行，确认 `标签 → 值` 的水平间距是 12px 而不是 4px。若视觉上过宽，说明设计意图本就不是 12px——此时应改 `.meta-row` 的值而不是恢复冲突，并在提交信息里说明。

- [ ] **Step 5: 回归确认**

Run: `npx tsc --noEmit && npm run build && npm run test:ui`
Expected: 全部通过

- [ ] **Step 6: 提交**

```bash
git add src/styles.css
git commit -m "fix(css): 合并重复的 .repo-dot 定义，解除 .metadata div 对 .meta-row 档距的覆盖"
```

---

## 收尾验证

全部任务完成后，逐条执行：

- [ ] `npx tsc --noEmit` —— 通过
- [ ] `cargo check`（在 `src-tauri/`）—— 通过。（若报路径指向 `D:\project\GVMT` 一类不存在的目录，那是 `target/` 缓存的旧绝对路径问题，用 `cargo clean -p tauri` 定向修复，不要怀疑源码）
- [ ] `npm run build` —— 通过
- [ ] `npm run test:ui` —— 通过
- [ ] `npm run dev` 实机走查：
  - 主区底部无横向滚动条（窗口 1280 与 900 两个宽度各看一次）
  - 工具栏与左栏的状态灯颜色正确
  - 命令栏与仓库信息卡的版本号一致（连续切换 4 个仓库）
  - 右栏标题只出现一次
  - 空状态两种文案可区分
  - 四张卡片可折叠且状态保持
  - 活动栏分组之间有分隔线
- [ ] 亮色与暗色两种主题各走查一遍

## 不在本期范围

- 视觉层改动（三级灰阶、token 值调整、排版）—— 期 2
- 标签配色重做 —— 期 3，与本计划无依赖，可并行
- 干净状态主区形态与「落后 N 版本」提示条 —— 期 4，依赖本期的卡片折叠机制
