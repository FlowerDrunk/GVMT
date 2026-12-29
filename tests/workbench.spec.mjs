import { appendFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { connect, workingCopies } from "./local-vcs.mjs";

test.describe("local working copies", () => {
  test.skip(!process.env.HUISTACK_VCS_TESTS, "Opt in with Git, svn and svnadmin on PATH");
  test.describe.configure({ mode: "serial", timeout: 60000 });
  let copies;
  test.beforeAll(() => {
    copies = workingCopies();
  });
  test.afterAll(() => copies?.dispose());

  const shot = async (page, name) => {
    if (process.env.HUISTACK_SHOTS && (!name.startsWith("before") || process.env.HUISTACK_BASELINE)) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: "docs/workbench/" + name + ".png", animations: "disabled" });
    }
  };
  test("legacy layout and modal diff", async ({ page }) => {
    await connect(page, copies, "flat");
    await page.goto(process.env.HUISTACK_BASELINE || "/");
    const row = page.locator(".change-row").filter({ hasText: "useSettings.ts" }).first();
    await expect(row).toBeVisible();
    await shot(page, "before");
    await row.dblclick();
    await expect(page.getByRole("dialog").locator(".diff-code-block")).toContainText("30000");
    await shot(page, "before-diff");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "提交", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "提交变更" })).toBeVisible();
    await shot(page, "before-commit");
  });

  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  const file = (p, name) => p.locator(".wb-path").filter({ hasText: name });
  const tree = (p, name) => p.locator(".wb-tree-item").filter({ hasText: name });
  const draft = (p) => p.getByLabel("提交信息");
  const box = (p, name) => p.getByRole("checkbox", { name: "选择 " + name, exact: true });
  async function start(page) {
    const controls = await connect(page, copies);
    await page.goto("/");
    await expect(btn(page, "HuiStack Desktop 本地变更")).toBeVisible();
    await expect(page.locator(".wb-tools")).not.toContainText("检测中");
    return controls;
  }
  test("overview, diff, actual staging, preview and rejected commit", async ({ page }) => {
    const { calls, logs } = await start(page);
    await expect(page.locator(".wb-metrics b")).toHaveText(["3", "2", "1", "0", "0"]);
    await page.locator(".wb-metrics button").first().click();
    await expect(page.locator("[data-repo]")).toHaveCount(3);
    await page.getByLabel("版本控制类型").selectOption("git");
    await expect(page.locator("[data-repo]")).toHaveCount(1);
    await btn(page, "HuiStack Desktop 本地变更").click();
    await file(page, "useSettings.ts").click();
    await expect(page.locator(".wb-preview .added").first()).toContainText("30000");
    await page.keyboard.press("ArrowDown");
    await expect(page.locator(".wb-preview")).toContainText("outline-offset");
    await page.keyboard.press("ArrowUp");
    await btn(page, "全屏查看").click();
    await expect(page.getByRole("dialog")).toContainText("30000");
    await page.keyboard.press("Escape");
    await btn(page, "树状").click();
    await expect(page.locator(".wb-filelist .wb-folder").first()).toBeVisible();
    await btn(page, "平铺").click();
    await file(page, "useSettings.ts").click({ button: "right" });
    await page.getByRole("menuitem", { name: "暂存", exact: true }).click();
    await expect(btn(page, "取消暂存 src/hooks/useSettings.ts")).toBeVisible();
    const cwd = copies.repos[0].path;
    expect(copies.git(cwd, "diff", "--cached", "--name-only")).toContain("src/hooks/useSettings.ts");
    appendFileSync(join(cwd, "src/hooks/useSettings.ts"), "\n// unstaged-only\n");
    await btn(page, "刷新").click();
    await expect(file(page, "useSettings.ts")).toHaveCount(2);
    await file(page, "useSettings.ts").first().click();
    await expect(page.locator(".wb-preview")).toContainText("unstaged-only");
    await file(page, "useSettings.ts").last().click();
    await expect(page.locator(".wb-preview")).toContainText("30000");
    await expect(page.locator(".wb-preview")).not.toContainText("unstaged-only");
    await draft(page).fill("调整工作区默认视图");
    await btn(page, "预览提交").click();
    const modal = page.getByRole("dialog");
    await expect(modal).toContainText("2 个文件");
    await expect(modal).not.toContainText("styles.css");
    await btn(page, "确认提交").click(); // the browser adapter always rejects this command
    await expect(page.getByRole("alert")).toContainText("任务中心");
    expect(calls.find((c) => c.command === "commit_repository").args.input).toMatchObject({
      push: false,
      exactScope: true,
    });
    expect(calls.some((c) => c.command === "retry_push")).toBe(false);
    expect(logs.some((l) => l.repositoryId === 1 && !l.success)).toBe(true);
    await expect(draft(page)).toHaveValue("调整工作区默认视图");
    await page.locator(".wb-taskbar").click();
    await page.locator(".wb-task summary").first().click();
    await expect(page.locator(".wb-task pre").first()).toContainText("禁止实际提交");
    await page.locator(".wb-taskbar").click();
    await btn(page, "取消暂存 src/hooks/useSettings.ts").click();
    await expect(file(page, "useSettings.ts")).toHaveCount(1);
    await box(page, "src/styles.css").check();
    await box(page, "src/hooks/useSettings.ts").check();
    await btn(page, "暂存所选 (2)").click();
    await expect(btn(page, "取消暂存 src/styles.css")).toBeVisible();
    await box(page, "src/styles.css").check();
    await box(page, "src/hooks/useSettings.ts").check();
    await btn(page, "取消暂存所选 (2)").click();
    await expect(btn(page, "暂存 src/styles.css")).toBeVisible();
  });

  test("SVN and mixed targets stay separate, drafts and selection survive search, refresh and reload", async ({
    page,
  }) => {
    const c = await start(page);
    await btn(page, "使用手册 本地变更").click();
    await expect(page.locator(".wb-middle")).not.toContainText("暂存");
    await expect(btn(page, "推送")).toHaveCount(0);
    await box(page, "guide.md").check();
    await draft(page).fill("手册草稿");
    await page.getByLabel("搜索变更").fill("install");
    await expect(file(page, "guide.md")).toHaveCount(0);
    await btn(page, "刷新").click();
    await btn(page, "预览提交").click();
    await expect(page.getByRole("dialog")).toContainText("guide.md");
    await expect(page.getByRole("dialog")).not.toContainText("install.md");
    await page.keyboard.press("Escape");
    await tree(page, "组件库").click();
    await draft(page).fill("Git 草稿");
    await expect(page.locator(".wb-compose")).toContainText("Git 暂存区 · 1");
    await page.locator(".wb-target button").last().click();
    await expect(draft(page)).toHaveValue("");
    await expect(page.locator(".wb-compose")).toContainText("SVN 工作副本 · 0");
    await box(page, "tokens.json").check();
    await draft(page).fill("SVN 草稿");
    await btn(page, "预览提交").click();
    await btn(page, "确认提交").click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(box(page, "tokens.json")).toBeChecked();
    expect(c.calls.find((c) => c.command === "commit_repository").args.input.files).toEqual([
      { path: "tokens.json", vcsType: "svn", status: "added" },
    ]);
    await page.locator(".wb-target button").first().click();
    await expect(draft(page)).toHaveValue("Git 草稿");
    await expect(box(page, "tokens.json")).not.toBeChecked();
    await tree(page, "使用手册").click();
    await expect(page.getByLabel("搜索变更")).toHaveValue("install");
    await page.getByLabel("搜索变更").clear();
    await expect(box(page, "guide.md")).toBeChecked();
    await expect(draft(page)).toHaveValue("手册草稿");
    await page.reload();
    await btn(page, "使用手册 本地变更").click();
    await expect(draft(page)).toHaveValue("手册草稿");
    expect(c.calls.some((c) => c.command === "set_git_staging")).toBe(false);
  });

  test("late diff, disappeared file and scroll restoration", async ({ page }) => {
    const c = await start(page);
    c.slowDiff = "src/hooks/useSettings.ts";
    await btn(page, "HuiStack Desktop 本地变更").click();
    await file(page, "useSettings.ts").click();
    await tree(page, "使用手册").click();
    await expect(page.locator(".wb-preview")).toContainText("HuiStack");
    await page.waitForTimeout(800);
    await expect(page.locator(".wb-preview")).not.toContainText("30000");
    const folder = join(copies.repos[0].path, "notes");
    for (let i = 0; i < 35; i++) writeFileSync(join(folder, "n" + i + ".md"), "line " + i);
    await tree(page, "HuiStack Desktop").click();
    await btn(page, "刷新").click();
    await file(page, "n20.md").click();
    await box(page, "notes/n20.md").check();
    const list = page.locator(".wb-filelist");
    const top = await list.evaluate((el) => el.scrollTop);
    expect(top).toBeGreaterThan(0);
    await btn(page, "刷新").click();
    await expect(box(page, "notes/n20.md")).toBeChecked();
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(top);
    unlinkSync(join(folder, "n20.md"));
    await btn(page, "刷新").click();
    await expect(page.locator(".wb-preview")).toContainText("n21.md");
    await page.getByLabel("状态过滤").selectOption("modified");
    await expect(file(page, "n21.md")).toHaveCount(0);
    await page.getByLabel("状态过滤").selectOption("");
    await expect(page.locator(".wb-preview")).toContainText("n21.md");
  });

  test("batch fast-forward stays in the background and keeps original repository ids", async ({ page }) => {
    const c = await start(page);
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    c.onUpdate = () => gate;
    for (const name of ["HuiStack Core", "发布工具"]) await box(page, name).check();
    await btn(page, "批量更新 (2)").click();
    await expect(page.locator(".wb-taskbar")).toContainText("2 进行中");
    await page.locator(".wb-taskbar").click();
    await btn(page, "HuiStack Desktop 本地变更").click();
    await file(page, "styles.css").click();
    await draft(page).fill("批量更新期间继续工作");
    await expect(page.locator(".wb-preview")).toContainText("outline-offset");
    await shot(page, "batch");
    await page.locator(".wb-taskbar").click();
    release();
    await expect(page.locator(".wb-taskbar")).not.toContainText("进行中");
    expect(c.logs.map((x) => x.repositoryId).sort()).toEqual([3, 6]);
    expect(c.logs.every((x) => x.success)).toBe(true);
    await expect(draft(page)).toHaveValue("批量更新期间继续工作");
    await expect(page.locator(".wb-top")).toContainText("HuiStack Desktop");
    await btn(page, "工作台").click();
    await expect(page.locator(".wb-metrics b").nth(1)).toHaveText("0");
  });

  test("cancel request does not fabricate cancellation", async ({ page }) => {
    const c = await start(page);
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    c.onUpdate = () => gate;
    await btn(page, "使用手册 本地变更").click();
    await btn(page, "更新").click();
    await page.locator(".wb-taskbar").click();
    await btn(page, "取消").click();
    await expect(page.locator(".wb-task summary")).toContainText("请求取消中");
    release();
    await expect(page.locator(".wb-task summary")).toContainText("已完成");
    expect(c.calls.find((x) => x.command === "cancel_operation").args.repositoryId).toBe(2);
  });

  test("navigation, palette, shortcuts, themes and resizable panes", async ({ page }) => {
    const { calls } = await start(page);
    await page.keyboard.press("Control+k");
    await page.getByLabel("查找仓库或常用命令").fill("强制更新");
    await expect(page.getByRole("dialog")).toContainText("没有匹配");
    await page.getByLabel("查找仓库或常用命令").fill("HuiStack Desktop");
    await page.keyboard.press("Enter");
    await expect(page.locator(".wb-preview")).toContainText("30000");
    await btn(page, "历史").click();
    await expect(page.locator(".wb-history").first()).toBeVisible();
    await expect(page.locator(".wb-preview .code-block")).toContainText("commit");
    await btn(page, "质量检查").click();
    await expect(page.locator(".quality-review-card")).toBeVisible();
    await btn(page, "PR/CI").click();
    await tree(page, "使用手册").click();
    await expect(page.locator(".wb-page")).toContainText("需要配置 GitHub");
    await tree(page, "HuiStack Desktop").click();
    await page.keyboard.press("Control+Shift+f");
    await expect(page.getByText("仓库根目录")).toBeVisible();
    await btn(page, "README.md").click();
    await expect(page.locator(".wb-preview")).toContainText("统一版本管理工作台");
    await page.keyboard.press("Control+Shift+d");
    const divider = page.getByRole("separator", { name: "变更栏宽度" });
    const area = await divider.boundingBox();
    await page.mouse.move(area.x + 2, area.y + 20);
    await page.mouse.down();
    await page.mouse.move(area.x + 30, area.y + 20);
    await page.mouse.up();
    await expect(divider).toHaveAttribute("aria-valuenow", "398");
    await divider.press("ArrowLeft");
    await expect(divider).toHaveAttribute("aria-valuenow", "386");
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement.matches(":focus-visible"))).toBe(true);
    await page.evaluate(() => localStorage.setItem("gvmt-theme", "dark"));
    await page.reload();
    await btn(page, "HuiStack Desktop 本地变更").click();
    await expect(divider).toHaveAttribute("aria-valuenow", "386");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator(".wb-preview")).toContainText("30000");
    await shot(page, "dark");
    await btn(page, "主题").click();
    await page.getByRole("button", { name: "期刊" }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".wb-preview")).toBeVisible();
    await shot(page, "custom");
    expect(calls.some((c) => c.command === "git_reset" || c.command === "svn_update_force_streaming_cmd")).toBe(
      false,
    );
  });

  test("preview rejects an index change and never dispatches commit", async ({ page }) => {
    const c = await start(page);
    await btn(page, "HuiStack Desktop 本地变更").click();
    await draft(page).fill("核对快照");
    await btn(page, "预览提交").click();
    await expect(page.getByRole("dialog")).toContainText("README.md");
    const cwd = copies.repos[0].path;
    appendFileSync(join(cwd, "README.md"), "\n## 补充\n");
    copies.git(cwd, "add", "--", "README.md");
    await btn(page, "确认提交").click();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(c.calls.filter((c) => c.command === "commit_repository")).toHaveLength(0);
    expect(c.logs[0].output).toContain("提交范围已变化");
    await expect(draft(page)).toHaveValue("核对快照");
  });

  test("sort, sync links, unavailable tools and failure details", async ({ page }) => {
    const c = await start(page);
    await page.getByLabel("搜索项目或仓库").fill("Desktop");
    await expect(page.locator("tbody tr[data-repo]")).toHaveCount(1);
    await page.getByLabel("搜索项目或仓库").clear();
    const sameProject = page.locator('tbody tr[data-repo="1"], tbody tr[data-repo="3"]');
    await page.locator("thead").getByRole("button", { name: "本地变更" }).click();
    await expect(sameProject.first()).toHaveAttribute("data-repo", "3");
    await page.locator("thead").getByRole("button", { name: "本地变更" }).click();
    await expect(sameProject.first()).toHaveAttribute("data-repo", "1");
    await btn(page, "Theme Studio 待推送").click();
    await expect(page.locator(".wb-sync")).toContainText("待推送");
    await page.getByRole("button", { name: /^推送/ }).click();
    await btn(page, "取消").click();
    expect(c.calls.some((x) => x.command === "retry_push")).toBe(false);
    c.fail = "get_repository_status";
    await btn(page, "刷新").click();
    await expect(page.locator(".wb-warning")).toContainText("测试故障");
    await expect(btn(page, "获取远端")).toBeDisabled();
    await btn(page, "工作台").click();
    await btn(page, "Theme Studio 异常").click();
    await expect(page.locator(".wb-sync")).toContainText("测试故障");
    c.fail = "";
    await btn(page, "刷新").click();
    await expect(page.locator(".wb-warning")).toBeHidden();
    await expect(btn(page, "获取远端")).toBeEnabled();
  });

  for (const [width, height, dpr] of [
    [1280, 720, 1],
    [1920, 1080, 1],
    [900, 640, 1],
    [1024, 576, 1.25],
    [853, 480, 1.5],
  ]) {
    test("viewport " + width + " × " + height + " @" + dpr, async ({ browser }) => {
      const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
      await start(p);
      const check = async (selectors) => {
        const clipped = await p.evaluate(
          (selectors) =>
            selectors.filter((selector) => {
              const e = document.querySelector(selector);
              const b = e.getBoundingClientRect();
              return (
                e.scrollWidth > e.clientWidth + 1 || b.x < 0 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1
              );
            }),
          selectors,
        );
        expect(clipped).toEqual([]);
      };
      await check([".wb-top", ".wb-home", ".wb-table-scroll", ".wb-tools", ".wb-metrics"]);
      await btn(p, "HuiStack Desktop 本地变更").click();
      await expect(p.locator(".wb-preview")).toContainText("30000");
      await check([".wb-top", ".wb-body", ".wb-compose", ".wb-preview", ".wb-filter", ".wb-filelist", ".wb-taskbar"]);
      await draft(p).fill("检查提交范围");
      await btn(p, "预览提交").click();
      await expect(btn(p, "确认提交")).toBeInViewport();
      await p.keyboard.press("Escape");
      if (dpr === 1.5) await shot(p, "scaled");
      await p.close();
    });
  }
});
