import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { workingCopies, connect } from "./local-vcs.mjs";

test.describe("desktop interactions", () => {
  test.skip(!process.env.HUISTACK_VCS_TESTS, "Needs local Git, SVN and svnadmin");
  test.describe.configure({ timeout: 60000 });
  let copies;
  const click = (page, name) => page.getByRole("button", { name, exact: true }).click();
  const switchTo = (page, name) => page.locator(".wb-tree-item").filter({ hasText: name }).click();
  const draft = (page) => page.getByLabel("提交信息");
  const enter = async (page) => {
    const c = await connect(page, copies);
    await page.goto("/");
    await click(page, "HuiStack Desktop 本地变更");
    await expect(page.locator(".wb-preview")).toContainText("30000");
    return c;
  };

  test.beforeAll(() => {
    copies = workingCopies();
  });
  test.afterAll(() => copies?.dispose());
  test("five pages, keyboard back and forward, dialog focus isolation", async ({ page }) => {
    const c = await enter(page);
    await draft(page).fill("保留工作上下文");
    await click(page, "预览提交");
    await expect(page.getByRole("dialog")).toContainText("确认提交范围");
    await page.keyboard.press("Control+3");
    await expect(page.locator(".wb-top h1")).toHaveText("仓库");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.locator(".wb-rail button").first().focus();
    for (const [key, title] of [
      ["3", "历史"],
      ["4", "质量检查"],
      ["5", "PR/CI"],
      ["1", "工作台"],
      ["2", "仓库"],
    ]) {
      await page.keyboard.press("Control+" + key);
      await expect(page.locator(".wb-top h1")).toHaveText(title);
    }
    await switchTo(page, "使用手册");
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(page.locator(".wb-top")).toContainText("HuiStack Desktop");
    await expect(draft(page)).toHaveValue("保留工作上下文");
    await page.keyboard.press("Alt+ArrowRight");
    await expect(page.locator(".wb-top")).toContainText("使用手册");
    const before = c.calls.filter((x) => x.command === "get_repository_status").length;
    await page.keyboard.press("F5");
    await expect
      .poll(() => c.calls.filter((x) => x.command === "get_repository_status").length)
      .toBeGreaterThan(before);
    expect(c.calls.some((x) => ["commit_repository", "retry_push"].includes(x.command))).toBe(false);
  });

  test("later refresh beats slow response, rapid switching preserves each draft", async ({ page }) => {
    const c = await enter(page);
    let unlock;
    const first = new Promise((resolve) => {
      unlock = resolve;
    });
    let blocked = false;
    c.onStatus = async (r) => {
      if (r.id === 1 && !blocked) {
        blocked = true;
        await first;
      }
    };
    await click(page, "刷新");
    await expect.poll(() => blocked).toBe(true);
    writeFileSync(join(copies.repos[0].path, "notes/new-after-refresh.md"), "latest data");
    await click(page, "刷新");
    const newest = page.locator(".wb-path").filter({ hasText: "new-after-refresh.md" });
    await expect(newest).toBeVisible();
    await newest.click();
    await draft(page).fill("桌面工作区");
    await switchTo(page, "使用手册");
    await draft(page).fill("文档工作区");
    unlock();
    for (let i = 0; i < 5; i++) {
      await switchTo(page, "HuiStack Desktop");
      await expect(draft(page)).toHaveValue("桌面工作区");
      await expect(newest).toBeVisible();
      await switchTo(page, "使用手册");
      await expect(draft(page)).toHaveValue("文档工作区");
    }
    await switchTo(page, "HuiStack Desktop");
    await expect(page.locator(".wb-preview")).toContainText("latest data");
  });

  test("missing svn tool blocks writes, busy polling keeps previous selection, recovery enables commands", async ({
    page,
  }) => {
    const c = await enter(page);
    await switchTo(page, "使用手册");
    const check = page.getByRole("checkbox", { name: "选择 guide.md" });
    await check.check();
    c.onStatus = (_r, status) => {
      status.busy = true;
      status.changes = [];
    };
    await click(page, "刷新");
    await expect(page.locator(".wb-actions .wb-spin")).toHaveCount(0);
    await expect(check).toBeChecked();
    c.onStatus = (_r, status) => {
      status.missingSvnCli = true;
    };
    await click(page, "刷新");
    await expect(page.locator(".wb-warning")).toContainText("SVN");
    const update = page.getByRole("button", { name: "更新", exact: true });
    await expect(update).toBeDisabled();
    c.onStatus = null;
    await click(page, "刷新");
    await expect(update).toBeEnabled();
    await expect(check).toBeChecked();
  });

  test("320 real untracked files, status search, multiselect and keyboard preview", async ({ page }) => {
    const folder = join(copies.repos[0].path, "notes");
    for (let i = 0; i < 320; i++) {
      writeFileSync(join(folder, "item-" + String(i).padStart(3, "0") + ".md"), "content " + i);
    }
    await enter(page);
    await page.getByLabel("状态过滤").selectOption("untracked");
    await page.getByLabel("搜索变更").fill("item-31");
    await expect(page.locator(".wb-path")).toHaveCount(10);
    await page.locator(".wb-path").nth(4).click();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator(".wb-preview")).toContainText("content 315");
    await page.getByRole("checkbox", { name: "选择 notes/item-315.md" }).check();
    await page.getByLabel("搜索变更").clear();
    await page.keyboard.press("Control+r");
    await expect(page.locator(".wb-path")).toHaveCount(322);
    await expect(page.getByRole("checkbox", { name: "选择 notes/item-315.md" })).toBeChecked();
    await expect(page.locator(".wb-preview")).toContainText("content 315");
  });

  test("real unresolved Git index shows up in the conflict filter", async ({ page }) => {
    const cwd = copies.repos[5].path;
    const blob = (name) => copies.git(cwd, "rev-parse", "HEAD:" + name);
    const filename = "README.md";
    const index =
      [
        "0 " + "0".repeat(40) + "\t" + filename,
        ...[filename, "package.json", "index.html"].map(
          (name, i) => "100644 " + blob(name) + " " + (i + 1) + "\t" + filename,
        ),
      ].join("\n") + "\n";
    // Populate the three conflict stages of the disposable index without making a merge commit.
    execFileSync("git", ["update-index", "--index-info"], { cwd, input: index, windowsHide: true });
    await connect(page, copies);
    await page.goto("/");
    await click(page, "发布工具 冲突");
    await expect(page.getByLabel("状态过滤")).toHaveValue("conflicted");
    await expect(page.locator(".wb-filelist")).toContainText(filename);
    await expect(page.getByRole("button", { name: "更新", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "预览提交" })).toBeDisabled();
  });

  test("an existing flat preference without a version marker is preserved", async ({ page }) => {
    await connect(page, copies, "flat");
    await page.addInitScript(() => {
      localStorage.removeItem("gvmt-layout-version");
    });
    await page.goto("/");
    await expect(page.locator(".app-shell")).toHaveAttribute("data-layout", "flat");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("gvmt-settings")).layoutStyle)).toBe("flat");
  });
});
