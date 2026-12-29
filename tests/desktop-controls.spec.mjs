import { expect, test as base } from "@playwright/test";
import { connect, workingCopies } from "./local-vcs.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const checkbox = (page, name) => page.getByRole("checkbox", { name, exact: true });
const selected = (page, name) => checkbox(page, "选择 " + name);
const taskbar = (page) => page.locator(".wb-taskbar");
const dialog = (page) => page.getByRole("dialog");
const closeDialog = async (page) => {
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
};

let copies;
const test = base.extend({
  // Stop at preview or cancel. Updates may only touch the local SVN working copy.
  vcs: [
    async ({ page }, use) => {
      const vcs = await connect(page, copies);
      vcs.onUpdate = async (repo) => {
        if (repo.id !== 2 || repo.vcsType !== "svn" || !repo.remoteUrl.startsWith("file:")) {
          throw new Error("Unexpected update target: " + repo.name);
        }
      };
      await page.goto("/");
      await expect(button(page, "HuiStack Desktop 本地变更")).toBeVisible({ timeout: 15000 });
      await expect(page.locator(".wb-tools")).not.toContainText("检测中", { timeout: 15000 });
      await use(vcs);
      const commands = vcs.calls.map(({ command }) => command);
      expect(
        commands.filter((cmd) =>
          /^(commit_repository|retry_push|set_git_staging|svn_update_force.*|git_stash_drop)$/.test(cmd),
        ),
      ).toEqual([]);
    },
    { auto: true },
  ],
});

test.describe("desktop control paths", () => {
  test.skip(!process.env.HUISTACK_VCS_TESTS, "Opt in with Git, svn and svnadmin on PATH");
  test.describe.configure({ timeout: 60000 });
  test.beforeAll(() => {
    copies = workingCopies();
  });
  test.afterAll(() => copies?.dispose());

  test("project folding, Shift range, indeterminate state and selecting only visible rows", async ({ page }) => {
    const group = page.locator(".wb-group button[title='HuiStack']");
    const all = checkbox(page, "全选可见仓库");
    const names = page.locator("tbody .wb-name");
    await group.click();
    await expect(group).toHaveAttribute("aria-expanded", "false");
    await expect(names).toHaveCount(4);
    await names.first().press("Space");
    await expect(all).toHaveJSProperty("indeterminate", true);
    await names.nth(2).click({ modifiers: ["Shift"] });
    await expect(page.locator("tbody input:checked")).toHaveCount(3);
    await names.nth(2).press("Control+a");
    await expect(all).toBeChecked();
    await group.click();
    await expect(names).toHaveCount(7);
    await expect(all).toHaveJSProperty("indeterminate", true);
    await expect(selected(page, "HuiStack Desktop")).not.toBeChecked();
    await expect(button(page, "批量更新 (4)")).toBeVisible();
    await button(page, "取消全部勾选").click();
    await expect(page.locator("tbody input:checked")).toHaveCount(0);
  });

  test("filtered batch updates skip hidden selections and retain the overview on return", async ({ page, vcs }) => {
    await selected(page, "HuiStack Desktop").check();
    await selected(page, "使用手册").check();
    const search = page.getByLabel("搜索项目或仓库");
    await search.fill("使用手册");
    await expect(button(page, "取消全部勾选")).toContainText("1 项已隐藏");
    await button(page, "批量更新 (1)").click();
    await expect(taskbar(page)).toContainText("已完成");
    expect(vcs.calls.filter(({ command }) => command === "update_repository").map(({ args }) => args.id)).toEqual([
      2,
    ]);
    await search.press("Enter");
    await expect(page.locator(".wb-top")).toContainText("使用手册");
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(search).toBeVisible();
    await expect(search).toHaveValue("使用手册");
    await button(page, "清除筛选").click();
    await expect(selected(page, "HuiStack Desktop")).toBeChecked();
    await expect(selected(page, "使用手册")).toBeChecked();
  });

  test("keyboard navigation in project tree and command-only palette", async ({ page }) => {
    await button(page, "HuiStack Desktop 本地变更").click();
    const current = page.locator(".wb-tree-item[aria-current=true]");
    const folder = page.locator(".wb-tree .wb-folder[title='HuiStack']");
    await current.press("ArrowLeft");
    await expect(folder).toBeFocused();
    await folder.press("ArrowLeft");
    await expect(folder).toHaveAttribute("aria-expanded", "false");
    await folder.press("ArrowRight");
    await expect(folder).toHaveAttribute("aria-expanded", "true");
    const filter = page.getByLabel("筛选仓库", { exact: true });
    await filter.fill("使用手册");
    await filter.press("ArrowDown");
    await expect(page.locator(".wb-tree-item")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator(".wb-top")).toContainText("使用手册");
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("combobox", { name: "查找仓库或常用命令" });
    await expect(palette).toBeFocused();
    await palette.fill(">");
    const results = dialog(page).getByRole("option");
    await expect(results.first()).toBeVisible();
    await expect(results.filter({ hasText: "HuiStack Desktop" })).toHaveCount(0);
    await expect(results.filter({ hasText: /强制更新|丢弃|推送|确认提交/ })).toHaveCount(0);
    await palette.fill("> 显示任务");
    await expect(results).toHaveCount(1);
    await palette.press("Enter");
    await expect(dialog(page)).toHaveCount(0);
    await expect(taskbar(page)).toHaveAttribute("aria-expanded", "true");
  });

  test("Git keyboard selection is independent from the staged-only Ctrl+Enter preview", async ({ page }) => {
    await button(page, "HuiStack Desktop 本地变更").click();
    const first = button(page, "src/hooks/useSettings.ts");
    await first.click();
    await first.press("Shift+ArrowDown");
    await expect(button(page, "src/styles.css")).toBeFocused();
    await expect(checkbox(page, "全选未暂存")).toBeChecked();
    await page.keyboard.press("Space");
    await expect(checkbox(page, "全选未暂存")).toHaveJSProperty("indeterminate", true);
    await expect(selected(page, "src/styles.css")).not.toBeChecked();
    await expect(selected(page, "src/hooks/useSettings.ts")).toBeChecked();
    await page.getByLabel("搜索变更").fill("src/");
    await first.press("Control+a");
    await expect(button(page, "暂存所选 (2)")).toBeVisible();
    const draft = page.getByLabel("提交信息");
    await draft.fill("范围由暂存区决定");
    await expect(page.locator(".wb-compose")).toContainText("含 1 个未显示的文件");
    await draft.press("Control+Enter");
    await expect(dialog(page).locator(".wb-scope li")).toHaveCount(1);
    await expect(dialog(page).locator(".wb-scope")).toContainText("README.md");
    await expect(dialog(page)).toContainText("含 1 个筛选或折叠隐藏的文件");
    await closeDialog(page);
    await expect(draft).toHaveValue("范围由暂存区决定");
    await page.getByLabel("搜索变更").clear();
    await expect(selected(page, "README.md")).not.toBeChecked();
    await expect(selected(page, "notes/keyboard.md")).not.toBeChecked();
  });

  test("SVN Ctrl+A only marks filtered files and a hidden selection is explicit at preview", async ({ page }) => {
    await button(page, "使用手册 本地变更").click();
    const filter = page.getByLabel("搜索变更");
    await filter.fill("guide");
    await button(page, "guide.md").press("Control+a");
    await filter.clear();
    await expect(selected(page, "guide.md")).toBeChecked();
    await expect(selected(page, "install.md")).not.toBeChecked();
    await button(page, "install.md").press("Space");
    await expect(checkbox(page, "全选待提交")).toBeChecked();
    await filter.fill("install");
    const draft = page.getByLabel("提交信息");
    await draft.fill("更新指南");
    await draft.press("Control+Enter");
    await expect(dialog(page).locator(".wb-scope li")).toHaveCount(2);
    await expect(dialog(page)).toContainText("guide.md");
    await expect(dialog(page)).toContainText("install.md");
    await expect(dialog(page)).toContainText("含 1 个筛选或折叠隐藏的文件");
    await closeDialog(page);
    await expect(page.locator(".wb-compose")).toContainText("SVN 工作副本 · 2");
  });

  test("mixed force update is disabled and SVN risk confirmation requires acknowledgement", async ({ page }) => {
    await page.setViewportSize({ width: 853, height: 480 });
    await button(page, "组件库 本地变更").click();
    const risk = button(page, "高风险操作");
    const force = page.getByRole("menuitem", { name: /强制更新 SVN/ });
    await risk.press("ArrowDown");
    await expect(force).toBeDisabled();
    await expect(force).toHaveAttribute("title", /混合仓库/);
    await page.keyboard.press("Escape");
    await expect(risk).toBeFocused();
    await page.locator(".wb-tree-item").filter({ hasText: "使用手册" }).click();
    await risk.click();
    await force.click();
    await expect(dialog(page)).toContainText("使用手册");
    await expect(dialog(page)).toContainText("永久删除");
    const confirm = button(page, "确认强制更新 SVN");
    await expect(confirm).toBeDisabled();
    await dialog(page).getByRole("checkbox").check();
    await expect(confirm).toBeEnabled();
    await closeDialog(page);
    await expect(taskbar(page)).toContainText("暂无任务");
  });

  test("successful and failed task filters, log search, Esc and focus restoration", async ({ page, vcs }) => {
    await button(page, "使用手册 本地变更").click();
    await button(page, "更新").click();
    await expect(taskbar(page)).toContainText("已完成");
    vcs.fail = "update_repository";
    await button(page, "更新").click();
    await expect(taskbar(page)).toContainText("失败");
    await taskbar(page).click();
    const filters = page.getByRole("group", { name: "任务筛选" });
    const tasks = page.locator(".wb-task summary");
    await expect(tasks).toHaveCount(2);
    await filters.getByRole("button", { name: /已完成/ }).click();
    await expect(tasks).toHaveCount(1);
    await expect(tasks).toContainText("已完成");
    await filters.getByRole("button", { name: /失败/ }).click();
    await expect(tasks).toHaveCount(1);
    await tasks.click();
    await expect(page.getByLabel("使用手册 命令日志")).toContainText("测试故障");
    const search = filters.getByRole("searchbox");
    await search.fill("未匹配");
    await expect(tasks).toHaveCount(0);
    await search.fill("update_repository");
    await expect(tasks).toHaveCount(1);
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await search.press("Escape");
    await expect(taskbar(page)).toHaveAttribute("aria-expanded", "false");
    await expect(taskbar(page)).toBeFocused();
    await taskbar(page).press("Enter");
    await expect(tasks).toContainText("测试故障");
  });
});
