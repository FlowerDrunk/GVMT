import { chromium, expect } from "@playwright/test";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { workingCopies } from "./local-vcs.mjs";

// Only the isolated QA binary may be used. Do not access the normal profile.
const exe = "src-tauri/target/debug/gvmt.exe";
if (!readFileSync(exe).includes("com.flowerdrunk.huistack-e2e")) throw Error("Build the isolated QA profile first");
const w = workingCopies();
const port = 17000 + Math.floor(Math.random() * 10000);
const child = spawn(exe, [], {
  windowsHide: true,
  stdio: "ignore",
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
  },
});
let browser;
let page;
try {
  await expect
    .poll(
      async () => {
        try {
          const endpoint = "http://127.0.0.1:" + port;
          if (!(await fetch(endpoint + "/json/version")).ok) return false;
          browser = await chromium.connectOverCDP(endpoint);
          return true;
        } catch {
          return false;
        }
      },
      { timeout: 20000 },
    )
    .toBe(true);
  const context = browser.contexts()[0];
  page = context.pages()[0] || (await context.waitForEvent("page"));
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.waitForURL("http://127.0.0.1:1420/");
  const invoke = (cmd, args) => page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [cmd, args]);
  const previous = await invoke("list_repositories");
  for (const repo of previous) {
    if (!repo.path.includes("huistack-e2e-")) throw Error("Unexpected QA repository");
    await invoke("delete_repository", { id: repo.id });
  }
  if (previous.length) await invoke("clear_operation_logs", { beforeDays: 0 });
  const ids = new Map();
  for (const r of w.repos) {
    const added = await invoke("add_repository", { input: { path: r.path } });
    ids.set(r.id, added.id);
    await invoke("update_repository_tags", { id: added.id, tags: r.tags });
    if (r.id === 1) {
      await invoke("save_quality_script", {
        input: {
          repositoryId: added.id,
          name: "Git 工作区检查",
          enabled: true,
          shell: "cmd",
          script: "git diff --check",
        },
      });
    }
    console.log(added.name, added.vcsType);
  }
  await page.evaluate(() => {
    localStorage.setItem("gvmt-settings", JSON.stringify({ layoutStyle: "modern", autoRefresh: false }));
    localStorage.setItem("gvmt-custom-theme", "");
    localStorage.setItem("gvmt-theme", "light");
  });
  await page.reload();
  const shot = async (name) => {
    await page.mouse.move(2, 2);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "docs/workbench/native-" + name + ".png", animations: "disabled", scale: "css" });
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  await expect(button("HuiStack Desktop 本地变更")).toBeVisible();
  await expect(page.locator(".wb-tools")).not.toContainText("检测中", { timeout: 20000 });
  await shot("home");
  await button("HuiStack Desktop 本地变更").click();
  await button("质量检查").click();
  await page.locator(".quality-script-item").getByRole("button", { name: "运行", exact: true }).click();
  await expect(page.locator(".quality-script-item")).toContainText("通过");
  await shot("quality");
  await button("仓库").click();
  await expect(page.locator(".wb-compose")).toContainText("检查 · 通过");
  await page.locator(".wb-path").filter({ hasText: "useSettings.ts" }).first().click();
  await expect(page.locator(".wb-preview")).toContainText("30000");
  await expect(page.locator(".wb-preview .added mark")).toHaveText(["30000", "tree"]);
  await expect(page.locator(".wb-preview .deleted mark")).toHaveText(["12000", "flat"]);
  await expect(page.locator(".wb-preview .code-content").first()).toHaveCSS("font-family", /JetBrains Mono Variable/);
  await page.getByLabel("提交信息").fill("调整工作区默认视图与刷新间隔");
  await shot("diff");
  await button("暂存 src/hooks/useSettings.ts").click();
  await expect(button("取消暂存 src/hooks/useSettings.ts")).toBeVisible();
  expect(w.git(w.repos[0].path, "diff", "--cached", "--name-only")).toContain("useSettings.ts");
  await button("预览提交").click();
  await expect(page.getByRole("dialog")).toContainText("useSettings.ts");
  await shot("preview");
  await page.keyboard.press("Escape");
  await button("取消暂存 src/hooks/useSettings.ts").click();
  await expect(button("暂存 src/hooks/useSettings.ts")).toBeVisible();
  await page.locator(".wb-tree-item").filter({ hasText: "使用手册" }).click();
  await page.getByRole("checkbox", { name: "选择 guide.md" }).check();
  await expect(page.locator(".wb-preview")).toContainText("HuiStack");
  await page.getByLabel("提交信息").fill("补充安装说明");
  await shot("svn");
  await button("预览提交").click();
  await expect(page.getByRole("dialog")).toContainText("guide.md");
  await page.keyboard.press("Escape");
  await page.locator(".wb-tree-item").filter({ hasText: "HuiStack Desktop" }).click();
  await expect(page.getByLabel("提交信息")).toHaveValue("调整工作区默认视图与刷新间隔");
  await page.locator(".wb-tree-item").filter({ hasText: "组件库" }).click();
  await expect(page.locator(".wb-filelist")).not.toContainText(".svn/");
  await expect(page.locator(".wb-compose")).toContainText("Git 暂存区 · 1");
  await page.locator(".wb-target button").last().click();
  await page.getByRole("checkbox", { name: "选择 tokens.json" }).check();
  await expect(page.locator(".wb-compose")).toContainText("SVN 工作副本 · 1");
  await expect(page.locator(".wb-filelist")).not.toContainText(".git/");
  expect(w.git(w.repos[4].path, "diff", "--cached", "--name-only")).toBe("tokens.json");
  await button("工作台").click();
  for (const name of ["HuiStack Core", "发布工具"])
    await page.getByRole("checkbox", { name: "选择 " + name }).check();
  await button("批量更新 (2)").click();
  await button("HuiStack Desktop 本地变更").click();
  await expect(page.locator(".wb-taskbar")).not.toContainText("进行中", { timeout: 20000 });
  await page.locator(".wb-taskbar").click();
  for (const name of ["HuiStack Core", "发布工具"]) {
    await expect(page.locator(".wb-task summary").filter({ hasText: name }).first()).toContainText("已完成");
  }
  await expect(page.locator(".wb-top")).toContainText("HuiStack Desktop");
  await expect(page.locator(".wb-preview .code-block")).toBeVisible();
  await shot("batch-result");
  await page.locator(".wb-taskbar").click();
  await button("历史").click();
  await expect(page.locator(".wb-history").first()).toBeVisible();
  await expect(page.locator(".wb-preview .code-block")).toBeVisible();
  await shot("history");
  await page.keyboard.press("Control+k");
  await expect(page.locator(".wb-palette input")).toBeVisible();
  await page.locator(".wb-palette input").fill(">");
  await shot("palette");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Exercise the actual Rust commands against a clean, isolated clone.
  const id = ids.get(4);
  const cwd = w.repos[3].path;
  w.git(cwd, "mv", "--", "README.md", "项目 文档.md");
  const changes = (await invoke("get_repository_status", { id })).changes;
  const renamed = changes.find((f) => f.status === "renamed");
  expect(renamed.originalPath).toBe("README.md");
  const diff = await invoke("get_repository_diff", { id, input: renamed });
  expect(diff.content).toContain("rename from README.md");
  await invoke("set_git_staging", { id, paths: [renamed.path], staged: false });
  expect(w.git(cwd, "diff", "--cached", "--name-only")).toBe("");
  const file = "src/styles.css";
  appendFileSync(join(cwd, file), "\n/* staged sample */\n");
  await invoke("set_git_staging", { id, paths: [file], staged: true });
  appendFileSync(join(cwd, file), "\n/* later edit */\n");
  const partial = (await invoke("get_repository_status", { id })).changes.find((f) => f.path === file);
  expect(partial.staged).toBe(true);
  expect(partial.worktreeStatus).toBe("modified");
  const cached = await invoke("get_repository_diff", { id, input: partial });
  expect(cached.content).toContain("+/* staged sample */");
  expect(cached.content).not.toContain("later edit");
  const unstaged = await invoke("get_repository_diff", { id, input: { ...partial, staged: false } });
  expect(unstaged.content).toContain("+/* later edit */");
  const fingerprint = await invoke("get_git_index", { id });
  w.git(cwd, "switch", "-c", "qa-branch-validation");
  expect(await invoke("get_git_index", { id })).not.toBe(fingerprint);
  expect(errors).toEqual([]);
  console.log("WebView2 / Tauri native checks passed including rename, partial index and branch identity");
} catch (e) {
  if (page) {
    console.error(
      (
        await page
          .locator("body")
          .innerText()
          .catch(() => "")
      ).slice(0, 1000),
    );
    await page.screenshot({ path: "test-results/native-error.png" }).catch(() => {});
  }
  throw e;
} finally {
  await browser?.close();
  if (child.exitCode === null && child.signalCode === null) {
    const done = once(child, "exit");
    child.kill();
    await done;
  }
  // Windows may still be releasing the working-copy handles after WebView2 exits.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  w.dispose();
}
