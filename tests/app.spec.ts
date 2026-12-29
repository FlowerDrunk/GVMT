import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const storedSettings = localStorage.getItem("gvmt-settings");
    const settings = storedSettings ? JSON.parse(storedSettings) : {};
    if (!settings.layoutStyle) settings.layoutStyle = "flat";
    localStorage.setItem("gvmt-settings", JSON.stringify(settings));
    localStorage.setItem("gvmt-layout-version", "2");

    const repositories = [
      {
        id: 1,
        name: "Selection backup",
        path: "D:\\project\\Selection backup",
        notes: "",
        tags: "",
        pathExists: true,
        vcsType: "svn",
        remoteUrl: "http://svn.example.local/repo/%E9%80%89%E5%9E%8B%E7%AE%A1%E7%90%86/HaierSelectionAppDir",
        branchOrRevision: "101",
        createdAt: "2026-04-30 10:00:00",
        updatedAt: "2026-04-30 10:00:00",
      },
      {
        id: 2,
        name: "GVMT",
        path: "C:\\Users\\31047\\Desktop\\GVMT",
        notes: "",
        tags: "",
        pathExists: true,
        vcsType: "git",
        remoteUrl: "https://github.com/FlowerDrunk/GVMT.git",
        branchOrRevision: "main",
        createdAt: "2026-04-30 10:00:00",
        updatedAt: "2026-04-30 10:00:00",
      },
    ];

    const changes = [
      { path: "src/App.tsx", status: "modified", vcsType: "git" },
      { path: "src-tauri/src/lib.rs", status: "modified", vcsType: "git" },
      { path: "CoilCalculatorWrapper/x64/runtime.dat", status: "untracked", vcsType: "svn" },
    ];

    const repositoryFiles = {
      repositoryId: 1,
      path: "",
      parentPath: null,
      entries: [
        {
          name: "src",
          path: "src",
          entryType: "directory",
          size: null,
          modifiedAt: 1777514400,
          children: [],
        },
        {
          name: "README.md",
          path: "README.md",
          entryType: "file",
          size: 3200,
          modifiedAt: 1777514400,
          children: [],
        },
      ],
    };

    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (command: string, args: Record<string, unknown>) => {
          switch (command) {
            case "list_repositories":
              return repositories;
            case "get_repository_status":
              return {
                repositoryId: args.id,
                vcsType: "mixed",
                clean: false,
                warning: null,
                missingSvnCli: false,
                summary: {
                  total: changes.length,
                  added: 0,
                  modified: 2,
                  deleted: 0,
                  untracked: 1,
                  conflicted: 0,
                },
                changes,
              };
            case "list_repository_files":
              return repositoryFiles;
            case "read_repository_file":
              return {
                repositoryId: args.id,
                path: args.relativePath,
                name: "README.md",
                size: 3200,
                modifiedAt: 1777514400,
                content: "# GVMT\n\n本地仓库文件预览",
                isBinary: false,
                warning: null,
              };
            case "get_repository_diff":
              return {
                repositoryId: args.id,
                path: "src/App.tsx",
                vcsType: "git",
                status: "modified",
                content: "--- a/src/App.tsx\n+++ b/src/App.tsx\n@@\n-old\n+new",
                isBinary: false,
                warning: null,
              };
            case "get_quality_scripts":
              return [
                {
                  id: 11,
                  repositoryId: args.repositoryId,
                  name: "TypeScript build",
                  enabled: true,
                  shell: "cmd",
                  script: "npm run build",
                  lastStatus: null,
                  lastDurationMs: null,
                  lastOutput: null,
                  createdAt: "2026-04-30 10:00:00",
                  updatedAt: "2026-04-30 10:00:00",
                },
              ];
            case "run_quality_script":
              return {
                scriptId: args.id,
                success: true,
                output: "vite build ok",
                durationMs: 1200,
              };
            case "get_commit_hooks":
              return [];
            case "delete_repository":
              return null;
            case "commit_repository":
              return [
                {
                  operation: "commit",
                  vcsType: "git",
                  success: true,
                  summary: "Git 提交完成",
                  output: "mock commit",
                  warning: null,
                  missingSvnCli: false,
                },
              ];
            case "git_log":
              return [
                {
                  hash: "abc1234",
                  author: "dev",
                  date: "2026-10-22 10:00:00 +0800",
                  message: "feat: mission control",
                },
              ];
            case "svn_log_command":
              return [
                {
                  revision: 101,
                  author: "dev",
                  date: "2026-10-22T10:00:00.000Z",
                  message: "svn: update working copy",
                },
              ];
            case "git_show_detail":
              return {
                hash: args.hash,
                author: "dev",
                date: "2026-10-22 10:00:00 +0800",
                message: "feat: mission control",
                files: [{ path: "src/App.tsx", changeType: "modified" }],
                diff: "diff --git a/src/App.tsx b/src/App.tsx\n--- a/src/App.tsx\n+++ b/src/App.tsx\n@@ -1 +1 @@\n-old line\n+new line",
              };
            case "list_operation_logs":
              return [];
            case "clear_operation_logs":
              return null;
            case "log_operation":
              return null;
            default:
              return repositories[0];
          }
        },
      },
    });
  });
});

test("workbench layout is clear and commit/delete flows open in dialogs", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "仓库列表" })).toBeVisible();
  await expect(page.getByText("Selection backup").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "文件浏览" })).toBeVisible();
  await expect(page.getByText("README.md")).toBeVisible();
  await expect(page.getByText("本地仓库文件预览")).toHaveCount(0);
  await page.getByRole("button", { name: /README\.md/ }).dblclick();
  const filePreviewDialog = page.getByRole("dialog", { name: "README.md" });
  await expect(filePreviewDialog).toBeVisible();
  await expect(filePreviewDialog.getByText("本地仓库文件预览")).toBeVisible();
  await filePreviewDialog.getByRole("button", { name: "关闭" }).click();
  await expect(filePreviewDialog).toBeHidden();
  const commitButton = page.getByRole("button", { name: "提交", exact: true });
  await expect(commitButton).toBeVisible();

  const appChange = page.locator(".change-row", { hasText: "App.tsx" }).first();
  await appChange.click();
  await expect(page.getByRole("dialog", { name: "src/App.tsx" })).toHaveCount(0);
  await appChange.dblclick();
  const diffDialog = page.getByRole("dialog", { name: "src/App.tsx" });
  await expect(diffDialog).toBeVisible();
  await expect(diffDialog.getByText("new", { exact: true })).toBeVisible();
  await expect(diffDialog.locator(".syntax-keyword").first()).toBeVisible();
  await diffDialog.locator(".modal-heading").getByRole("button", { name: "关闭" }).click();
  await expect(diffDialog).toBeHidden();

  await page.locator(".change-row", { hasText: "lib.rs" }).first().click({ button: "right" });
  await page.getByRole("button", { name: "查看 diff" }).click();
  const contextDiffDialog = page.getByRole("dialog", { name: "src-tauri/src/lib.rs" });
  await expect(contextDiffDialog).toBeVisible();
  await contextDiffDialog.locator(".modal-heading").getByRole("button", { name: "关闭" }).click();

  const workspace = await page.locator(".workspace").boundingBox();
  const explorer = await page.locator(".explorer-pane").boundingBox();
  const changes = await page.locator(".changes-pane").boundingBox();
  expect(workspace).not.toBeNull();
  expect(explorer).not.toBeNull();
  expect(changes).not.toBeNull();
  expect(explorer!.x + explorer!.width).toBeLessThanOrEqual(workspace!.x + 2);
  expect(changes!.width).toBeGreaterThan(260);

  await page.getByRole("tab", { name: "评审与质量" }).click();
  await expect(page.getByText("http://svn.example.local/repo/选型管理/HaierSelectionAppDir")).toBeVisible();
  await expect(page.getByText("%E9%80%89%E5%9E%8B")).toHaveCount(0);
  // 质量检查脚本卡片：展开后运行一条脚本，结果回显状态与耗时
  const qualityCard = page.locator(".review-card").filter({ hasText: "质量检查脚本" });
  await expect(qualityCard).toBeVisible();
  const scriptItem = qualityCard.locator(".quality-script-item", { hasText: "TypeScript build" });
  await expect(scriptItem).toBeVisible();
  await scriptItem.getByRole("button", { name: "运行", exact: true }).click();
  await expect(scriptItem.getByText("通过", { exact: false })).toBeVisible();
  await expect(scriptItem.getByText("1200ms", { exact: true })).toBeVisible();

  await commitButton.click();
  const commitDialog = page.getByRole("dialog", { name: "提交变更" });
  await expect(commitDialog).toBeVisible();
  await expect(commitDialog.getByText("提交钩子")).toBeVisible();
  await expect(commitDialog.getByText("选中文件", { exact: true })).toBeVisible();
  await expect(commitDialog.getByPlaceholder("说明这次变更的目的...")).toBeVisible();
  await commitDialog.locator(".modal-actions").getByRole("button", { name: "取消", exact: true }).click();
  await expect(commitDialog).toBeHidden();
  await page.waitForTimeout(500);

  await page.locator(".repo-list").getByRole("button", { name: /Selection backup/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "删除记录" }).click();
  const deleteDialog = page.getByRole("dialog", { name: "删除仓库记录" });
  await expect(deleteDialog).toBeVisible();
  await expect(deleteDialog.getByText("将从汇栈的本地列表中移除")).toBeVisible();
  await deleteDialog.locator(".modal-actions").getByRole("button", { name: "取消", exact: true }).click();

  await page.locator(".activity-rail").getByRole("button", { name: "设置" }).click();
  const settingsDialog = page.getByRole("dialog", { name: "设置" });
  await expect(settingsDialog).toBeVisible();
  await expect(settingsDialog.getByText("SVN", { exact: true })).toBeVisible();
  await expect(settingsDialog.getByLabel("界面语言")).toBeVisible();
  await settingsDialog.getByLabel("界面语言").click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(page.getByText("Repos").first()).toBeVisible();
  await expect(page.getByText("Update").first()).toBeVisible();
  await page.getByRole("dialog", { name: "Settings" }).getByText("Done").click();
  await expect(page.getByRole("button", { name: "Open in Terminal", exact: true })).toBeVisible();
});

test("终端按钮打开当前仓库，等待期间禁用并显示启动错误", async ({ page }) => {
  await page.goto("/");
  const terminal = page.getByRole("button", { name: "通过终端打开", exact: true });
  await expect(terminal).toBeEnabled();
  await page.evaluate(() => {
    type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;
    const host = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; terminalPaths: string[]; releaseTerminal: () => void };
    const original = host.__TAURI_INTERNALS__.invoke;
    host.terminalPaths = [];
    host.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command !== "open_in_terminal") return original(command, args);
      host.terminalPaths.push(String(args.path));
      if (host.terminalPaths.length === 1) {
        return new Promise<void>((resolve) => { host.releaseTerminal = resolve; });
      }
      if (host.terminalPaths.length === 3) throw new Error("terminal launch failed");
      return null;
    };
  });
  await terminal.click();
  await expect(terminal).toBeDisabled();
  await page.evaluate(() => (window as unknown as { releaseTerminal: () => void }).releaseTerminal());
  await expect(terminal).toBeEnabled();
  await page.screenshot({ path: "test-results/terminal-toolbar.png" });
  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await terminal.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { terminalPaths: string[] }).terminalPaths)).toEqual([
    "D:\\project\\Selection backup",
    "C:\\Users\\31047\\Desktop\\GVMT",
  ]);
  await terminal.focus();
  await page.keyboard.press("Enter");
  const failureDialog = page.getByRole("dialog");
  await expect(failureDialog.getByText("打开终端失败", { exact: true })).toBeVisible();
  await expect(failureDialog.getByText("terminal launch failed", { exact: true }).first()).toBeVisible();
  await failureDialog.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(terminal).toBeEnabled();
});

for (const mode of ["empty", "missing"] as const) {
  test(`终端按钮在${mode === "empty" ? "未选择仓库" : "仓库目录不存在"}时禁用`, async ({ page }) => {
    await page.addInitScript((repositoryMode) => {
      type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;
      const host = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } };
      const original = host.__TAURI_INTERNALS__.invoke;
      host.__TAURI_INTERNALS__.invoke = async (command, args) => {
        const result = await original(command, args);
        if (command !== "list_repositories") return result;
        return repositoryMode === "empty" ? [] : (result as object[]).map((repository) => ({ ...repository, pathExists: false }));
      };
    }, mode);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "通过终端打开", exact: true })).toBeDisabled();
  });
}

test("切换仓库时旧的慢状态请求不会挡住或覆盖当前仓库", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".status-panel .status-clean-badge")).toBeVisible();
  await page.evaluate(() => {
    type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;
    const host = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; releaseSlowStatus?: () => void; slowStatusStarted?: boolean };
    const original = host.__TAURI_INTERNALS__.invoke;
    host.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === "get_repository_status" && args.id === 2) {
        host.slowStatusStarted = true;
        return new Promise((resolve) => { host.releaseSlowStatus = () => resolve({
          repositoryId: 2, vcsType: "git", clean: false, busy: false, warning: null, missingSvnCli: false,
          summary: { total: 1, added: 0, modified: 1, deleted: 0, untracked: 0, conflicted: 0 },
          changes: [{ path: "old-repo-only.txt", status: "modified", vcsType: "git", staged: false }],
        }); });
      }
      return original(command, args);
    };
  });

  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { slowStatusStarted?: boolean }).slowStatusStarted)).toBe(true);
  await page.locator(".repo-item").filter({ hasText: "Selection backup" }).click();
  await expect(page.locator(".status-panel .status-clean-badge")).toBeVisible();
  await page.evaluate(() => (window as unknown as { releaseSlowStatus: () => void }).releaseSlowStatus());
  await expect(page.locator(".change-row", { hasText: "old-repo-only.txt" })).toHaveCount(0);
});

test("切回 SVN 仓库时工作副本版本读取本地最新值", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;
    const host = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } };
    const original = host.__TAURI_INTERNALS__.invoke;
    host.__TAURI_INTERNALS__.invoke = (command, args) =>
      command === "get_repository_revision" && args.id === 1 ? Promise.resolve("202") : original(command, args);
  });
  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await page.locator(".repo-item").filter({ hasText: "Selection backup" }).click();
  await expect(page.locator(".repository-summary-panel .meta-branch")).toHaveText("202");
});

test("新增仓库入口在侧栏顶部并通过弹窗完成", async ({ page }) => {
  await page.goto("/");
  const cta = page.locator(".explorer-pane").getByRole("button", { name: "新增仓库" });
  await expect(cta).toBeVisible();
  await cta.click();

  const dialog = page.getByRole("dialog", { name: "新增仓库" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "打开本地仓库" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "克隆远程仓库" })).toBeVisible();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();
});

test("三种布局可切换，侧栏可从面板头部折叠", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".app-shell")).toHaveAttribute("data-layout", "flat");

  const themeButton = page.locator(".rail-nav button").filter({ has: page.locator("circle") });
  await themeButton.click();
  const dialog = page.locator(".theme-dialog");
  await expect(dialog.locator(".layout-choice")).toHaveCount(3);
  await dialog.getByRole("button", { name: /现代工作台/ }).click();
  await expect(page.locator(".wb")).toHaveAttribute("data-layout", "modern");
  await dialog.getByRole("button", { name: "任务流" }).click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-layout", "mission");
  await dialog.getByRole("button", { name: "极简" }).click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-layout", "flat");

  const flatBar = await page.evaluate(() => {
    const bar = document.querySelector(".command-bar")!.getBoundingClientRect();
    const workspace = document.querySelector(".workspace")!.getBoundingClientRect();
    const info = document.querySelector(".command-info-block")!.getBoundingClientRect();
    const buttons = document.querySelector(".command-primary-block")!.getBoundingClientRect();
    return {
      barWidth: Math.round(bar.width),
      workspaceWidth: Math.round(workspace.width),
      infoWidth: Math.round(info.width),
      sameRow: Math.abs(info.y - buttons.y) < 2,
    };
  });
  expect(Math.abs(flatBar.barWidth - flatBar.workspaceWidth)).toBeLessThanOrEqual(2);
  expect(flatBar.infoWidth).toBeGreaterThan(250);
  expect(flatBar.sameRow).toBe(true);

  await page.keyboard.press("Escape");

  await page.locator(".explorer-pane").getByRole("button", { name: "关闭仓库管理" }).click();
  await expect(page.locator(".explorer-pane")).toBeHidden();
  await page.locator(".rail-nav .rail-button").first().click();
  await expect(page.locator(".explorer-pane")).toBeVisible();
});

test("Mission Control 任务流布局可直接操作", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("gvmt-settings", JSON.stringify({
      autoRefresh: true,
      refreshIntervalMs: 12000,
      defaultViewMode: "flat",
      language: "zh-CN",
      svnDepth: "infinity",
      layoutStyle: "mission",
    }));
  });
  await page.reload();
  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();

  await expect(page.locator(".app-shell")).toHaveAttribute("data-layout", "mission");
  const taskCard = page.locator(".mission-task-card");
  await expect(taskCard).toBeVisible();
  await expect(page.locator(".mission-task-card.commit")).toBeVisible();
  await expect(taskCard.getByRole("heading", { name: "准备提交" })).toBeVisible();
  await expect(page.locator(".mission-composer")).toHaveCount(0);
  await expect(page.locator(".mission-task-actions")).toHaveCount(0);
  await expect(page.locator(".sidebar-task").filter({ hasText: "准备提交" })).toHaveCount(0);

  const layout = await page.evaluate(() => {
    const card = document.querySelector(".mission-task-card")!.getBoundingClientRect();
    const info = document.querySelector(".command-info-block")!.getBoundingClientRect();
    const buttons = document.querySelector(".command-primary-block")!.getBoundingClientRect();
    return {
      cardWidth: Math.round(card.width),
      infoY: Math.round(info.y),
      buttonsY: Math.round(buttons.y),
      topBarHeight: Math.round(info.height),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  expect(layout.cardWidth).toBeGreaterThan(300);
  expect(layout.infoY).toBe(layout.buttonsY);
  expect(layout.topBarHeight).toBeLessThan(80);
  expect(layout.scrollWidth).toBe(layout.clientWidth);

  await taskCard.locator(".mission-step").filter({ hasText: "提交变更" }).click();
  const dialog = page.getByRole("dialog", { name: "提交变更" });
  await expect(dialog).toBeVisible();
  await dialog.locator(".modal-actions").getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.locator(".mission-timeline").click();
  const activityDialog = page.getByRole("dialog", { name: "活动详情" });
  await expect(activityDialog).toBeVisible();
  await expect(activityDialog.getByText("提交历史")).toBeVisible();
  await expect(activityDialog.getByText("本地 SVN 活动")).toBeVisible();
  await expect(activityDialog.getByText("feat: mission control")).toBeVisible();

  const svnColumn = await activityDialog.locator(".activity-svn").boundingBox();
  const historyColumn = await activityDialog.locator(".activity-history").boundingBox();
  expect(svnColumn!.x).toBeLessThan(historyColumn!.x);

  const historyRow = activityDialog.locator(".activity-history-row").filter({ hasText: "feat: mission control" });
  await historyRow.dblclick();
  const commitDialog = page.getByRole("dialog", { name: "abc1234" });
  await expect(commitDialog).toBeVisible();
  await expect(commitDialog.getByText("App.tsx").first()).toBeVisible();

  await commitDialog.locator(".change-row.flat").first().click();
  const diffDialog = page.getByRole("dialog", { name: "src/App.tsx" });
  await expect(diffDialog).toBeVisible();
  await expect(diffDialog.locator(".diff-code-block")).toBeVisible();
  await diffDialog.getByRole("button", { name: "关闭" }).click();
  await expect(diffDialog).toBeHidden();

  await commitDialog.getByRole("button", { name: "关闭" }).click();
  await expect(commitDialog).toBeHidden();

  const svnChange = activityDialog.locator(".activity-svn-change").filter({ hasText: "runtime.dat" });
  await svnChange.dblclick();
  const changeDialog = page.getByRole("dialog", { name: "CoilCalculatorWrapper/x64/runtime.dat" });
  await expect(changeDialog).toBeVisible();
  await expect(changeDialog.getByText("路径")).toBeVisible();
  await changeDialog.getByRole("button", { name: "关闭" }).click();
  await expect(changeDialog).toBeHidden();

  await activityDialog.getByRole("button", { name: "关闭" }).click();
  await expect(activityDialog).toBeHidden();
});

test("期刊与 8bit 游戏像素主题可应用", async ({ page }) => {
  await page.goto("/");
  const themeButton = page.locator(".rail-nav button").filter({ has: page.locator("circle") });

  await themeButton.click();
  const dialog = page.locator(".theme-dialog");
  await expect(dialog.getByRole("button", { name: "期刊" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "8bit游戏像素" })).toBeVisible();

  await dialog.getByLabel("字体").click();
  await page.getByRole("option", { name: /^等宽/ }).click();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--font-ui"))).toContain("monospace");
  const unifiedFonts = await page.evaluate(() =>
    [".pane-header h1", ".repo-item", ".cmd-btn", ".command-info"].map((selector) => {
      const element = document.querySelector(selector);
      return element ? getComputedStyle(element).fontFamily : null;
    }),
  );
  expect(unifiedFonts.every((family) => family?.toLowerCase().includes("monospace"))).toBe(true);

  await themeButton.click();
  await dialog.getByLabel("字体").click();
  await page.getByRole("option", { name: "跟随主题", exact: true }).click();
  await page.keyboard.press("Escape");

  await themeButton.click();
  await dialog.getByRole("button", { name: "期刊" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("html")).toHaveAttribute("data-theme-preset", "journal");

  await themeButton.click();
  await page.locator(".theme-dialog").getByRole("button", { name: "8bit游戏像素" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("html")).toHaveAttribute("data-theme-preset", "8bit");
});

