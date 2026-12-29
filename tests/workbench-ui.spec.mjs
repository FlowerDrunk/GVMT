import { test, expect } from "@playwright/test";
import { workingCopies, connect } from "./local-vcs.mjs";

test.describe("desktop visual and focus regression", () => {
  test.skip(!process.env.HUISTACK_VCS_TESTS, "Requires Git, SVN and svnadmin");
  test.describe.configure({ timeout: 60000 });
  let w;
  test.beforeAll(() => {
    w = workingCopies();
  });
  test.afterAll(() => w?.dispose());
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const enter = async (p, copies = w) => {
    const c = await connect(p, copies);
    await p.goto("/");
    await button(p, "HuiStack Desktop 本地变更").click();
    await expect(p.locator(".wb-preview")).toContainText("30000");
    return c;
  };
  const shot = async (p, name) => {
    if (process.env.HUISTACK_SHOTS) {
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: "docs/workbench/" + name + ".png", animations: "disabled" });
    }
  };

  test("offline UI and code fonts, precise inline changes and full-screen parity", async ({ page }) => {
    const fonts = [];
    page.on("response", (r) => {
      if (r.request().resourceType() === "font") fonts.push([new URL(r.url()).hostname, r.status()]);
    });
    await enter(page);
    await page.evaluate(() => document.fonts.ready);
    expect(fonts.length).toBeGreaterThanOrEqual(2);
    expect(fonts.every(([host, status]) => host === "127.0.0.1" && status === 200)).toBe(true);
    const preview = page.locator(".wb-preview");
    await expect(page.locator(".wb-brand strong")).toHaveCSS("font-family", /Inter Variable/);
    await expect(preview.locator(".code-content").first()).toHaveCSS("font-family", /JetBrains Mono Variable/);
    await expect(preview.locator(".deleted mark")).toHaveText(["12000", "flat"]);
    await expect(preview.locator(".added mark")).toHaveText(["30000", "tree"]);
    const lines = await preview.locator(".code-content").allTextContents();
    const path = "src/hooks/useSettings.ts";
    const raw = w.git(w.repos[0].path, "diff", "--", path).split(/\r?\n/);
    expect(lines).toEqual(raw.slice(raw.findIndex((line) => line.startsWith("@@"))));
    await button(page, "全屏查看").click();
    const dialog = page.getByRole("dialog", { name: path });
    await expect(dialog.locator(".added mark")).toHaveText(["30000", "tree"]);
    await expect(dialog.locator(".code-content").first()).toHaveCSS("font-family", /JetBrains Mono Variable/);
    await page.keyboard.press("Escape");
    await button(preview, "文件").click();
    await expect(preview).toContainText("工作区文件");
    await expect(preview.locator("mark")).toHaveCount(0);
  });

  test("explicit theme fonts and the default palette survive reopening", async ({ page }) => {
    await enter(page);
    await page.evaluate(() => {
      localStorage.setItem("gvmt-custom-theme", JSON.stringify({
        algorithm: "light",
        token: { fontFamily: "Verdana, sans-serif", fontFamilyCode: "Consolas, monospace", colorPrimary: "#35658a" },
      }));
    });
    await page.reload();
    await button(page, "HuiStack Desktop 本地变更").click();
    const code = page.locator(".wb-preview .code-content").first();
    await expect(code).toHaveCSS("font-family", /Consolas/);
    await expect(page.locator(".wb-brand strong")).toHaveCSS("font-family", /Verdana/);
    await button(page, "主题").click();
    const dialog = page.locator(".theme-dialog");
    await dialog.getByLabel("字体").click();
    await page.getByRole("option", { name: /^等宽/ }).click();
    await expect(page.locator(".wb-brand strong")).toHaveCSS("font-family", /monospace/);
    await expect(code).toHaveCSS("font-family", /^Consolas/);
    await dialog.getByLabel("字体").click();
    await page.getByRole("option", { name: "跟随主题", exact: true }).click();
    await button(dialog, "默认").click();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.locator(".wb-brand strong")).toHaveCSS("font-family", /Inter Variable/);
    await expect(page.locator("html")).not.toHaveAttribute("data-custom-theme", "");
    expect(await page.evaluate(() => localStorage.getItem("gvmt-custom-theme"))).toBe("");
  });

  test("stock palettes keep small text legible in the actual rendered controls", async ({ page }) => {
    await connect(page, w);
    await page.goto("/");
    for (const mode of ["light", "dark"]) {
      await page.evaluate((theme) => localStorage.setItem("gvmt-theme", theme), mode);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme-resolved", mode);
      await expect(button(page, "HuiStack Desktop 本地变更")).toBeVisible();
      const check = async (selectors) => {
        const failures = await page.evaluate((selectors) => {
          const ctx = document.createElement("canvas").getContext("2d");
          const luminance = () => {
            const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((byte) => {
              const v = byte / 255;
              return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
          };
          const paint = (color) => {
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
          };
          const errors = [];
          for (const selector of selectors) {
            const elements = document.querySelectorAll(selector);
            if (!elements.length) errors.push(selector + " missing");
            for (const e of elements) {
              const layers = [];
              for (let n = e; n; n = n.parentElement) layers.unshift(getComputedStyle(n).backgroundColor);
              ctx.clearRect(0, 0, 1, 1);
              layers.forEach(paint);
              const bg = luminance();
              paint(getComputedStyle(e).color);
              const fg = luminance();
              const ratio = Math.max(bg, fg) / Math.min(bg, fg);
              if (ratio < 4.5) errors.push(selector + " " + e.textContent + " " + ratio.toFixed(2));
            }
          }
          return errors;
        }, selectors);
        expect(failures, mode).toEqual([]);
      };
      await check([".wb-project-nav h2", ".wb-btn.primary", ".wb-metrics b", ".wb-count", ".wb-revision"]);
      await button(page, "HuiStack Desktop 本地变更").click();
      await expect(page.locator(".wb-preview")).toContainText("30000");
      await check([".wb-file-label small", ".wb-file .change-badge", ".wb-section small", ".wb-diff-tools > span",
        ".wb-preview mark", ".code-gutter:not(:empty)", ".wb-preview-title span", ".wb-taskbar strong"]);
    }
  });

  test("composer and full screen restore focus, wrapping persists in both views", async ({ page }) => {
    await enter(page);
    const editor = page.getByLabel("提交信息");
    const dialog = page.getByRole("dialog");
    await editor.fill("继续编辑");
    for (const keys of ["Control+k", "Control+Enter"]) {
      await editor.press(keys);
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(editor).toBeFocused();
    }
    const full = button(page, "全屏查看");
    const wrapped = button(page, "自动换行");
    await expect(wrapped).toHaveAttribute("aria-pressed", "true");
    await full.click();
    await button(dialog, "自动换行").click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(full).toBeFocused();
    await expect(wrapped).toHaveAttribute("aria-pressed", "false");
    await expect(editor).toHaveValue("继续编辑");
  });

  test("context action switches file back to diff and filtering finds collapsed rows", async ({ page }) => {
    await enter(page);
    const preview = page.locator(".wb-preview");
    await button(preview, "文件").click();
    await expect(preview).toContainText("工作区文件");
    const path = page.locator(".wb-path").filter({ hasText: "useSettings.ts" });
    await path.click({ button: "right" });
    await page.getByRole("menuitem", { name: "查看 Diff" }).click();
    await expect(preview.locator(".added").first()).toContainText("30000");
    await button(page, "树状").click();
    const folder = page.locator(".wb-filelist .wb-folder").filter({ hasText: "src" }).first();
    await folder.click();
    await expect(path).toHaveCount(0);
    const search = page.getByLabel("搜索变更");
    await search.fill("useSettings");
    await expect(path).toBeVisible();
    await search.clear();
    await expect(path).toHaveCount(0);
    await page.getByLabel("状态过滤").selectOption("modified");
    await expect(path).toBeVisible();
  });

  test("Ctrl+K reveals a hidden repository and an SVN scan failure preserves the check list", async ({ page }) => {
    const c = await enter(page);
    const treeSearch = page.getByLabel("筛选仓库");
    await treeSearch.fill("Desktop");
    await treeSearch.press("Control+k");
    const q = page.getByLabel("查找仓库或常用命令");
    await q.fill("使用手册");
    await q.press("Enter");
    await expect(page.locator(".wb-tree-item[aria-current=true]")).toContainText("使用手册");
    await expect(treeSearch).toHaveValue("");
    const file = page.getByRole("checkbox", { name: "选择 guide.md" });
    await file.check();
    c.onStatus = (_r, s) => {
      s.warning = "SVN 读取失败";
      s.changes = [];
    };
    await button(page, "刷新").click();
    await expect(page.locator(".wb-warning")).toContainText("读取失败");
    await expect(button(page, "更新")).toBeDisabled();
    c.onStatus = null;
    await button(page, "刷新").click();
    await expect(file).toBeChecked();
  });

  test("narrow pane minimum, dark startup, theme selection and long branch names", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 853, height: 480 });
    await page.addInitScript(() => localStorage.setItem("gvmt-theme", "dark"));
    const copies = {
      ...w,
      repos: w.repos.map((r) => ({ ...r, branchOrRevision: "feature/issue-1234-long-name/extension" })),
    };
    await enter(page, copies);
    const bars = page.getByRole("separator");
    await expect(bars.first()).toHaveAttribute("aria-valuenow", "170");
    await expect(bars.last()).toHaveAttribute("aria-valuenow", "290");
    for (const key of ["End", "Home"]) {
      await bars.first().press(key);
      await bars.last().press(key);
      const clipped = await page
        .locator(".wb-top,.wb-filelist,.wb-filter,.wb-compose,.wb-preview .wb-pane-head,.wb-taskbar")
        .evaluateAll((els) =>
          els
            .filter(
              (e) =>
                e.scrollWidth > e.clientWidth + 1 ||
                (e.scrollHeight > e.clientHeight + 1 && !e.matches(".wb-filelist")),
            )
            .map((el) => el.className),
        );
      expect(clipped).toEqual([]);
      const diff = await button(page.locator(".wb-preview"), "Diff").boundingBox();
      const raw = await button(page.locator(".wb-preview"), "文件").boundingBox();
      expect(Math.abs(diff.y - raw.y)).toBeLessThan(2);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await button(page, "主题").click();
    await expect(page.locator(".layout-choice .layout-icon")).toHaveCount(3);
    await expect(page.locator(".layout-choice.active")).toContainText("现代工作台");
    await shot(page, "layout-picker");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("project navigation scopes counts and excludes other projects from the selection", async ({ page }) => {
    await connect(page, w);
    await page.goto("/");
    const name = button(page, "HuiStack Desktop");
    await name.hover();
    await expect(name).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const projects = page.locator(".wb-project-nav");
    await projects.getByRole("button", { name: /HuiStack/ }).click();
    await expect(page.locator(".wb-top")).toContainText("3 个仓库");
    await expect(page.locator(".wb-metrics b")).toHaveText(["2", "1", "0", "0", "0"]);
    await expect(page.locator("[data-repo]")).toHaveCount(3);
    const selected = page.getByRole("checkbox", { name: "选择 HuiStack Core", exact: true });
    await selected.check();
    await projects.getByRole("button", { name: /工程工具/ }).click();
    await expect(page.locator("[data-repo]")).toHaveCount(2);
    await expect(page.locator(".wb-metrics b")).toHaveText(["0", "1", "0", "0", "0"]);
    await expect(page.getByRole("button", { name: /批量更新/ })).toBeDisabled();
    await projects.getByRole("button", { name: /全部项目/ }).click();
    await expect(selected).toBeChecked();
    await expect(page.locator("[data-repo]")).toHaveCount(7);
    await expect(page.locator(".wb-metrics b")).toHaveText(["3", "2", "1", "0", "0"]);
  });

  test("empty state opens the existing repository dialog", async ({ page }) => {
    await connect(page, { ...w, repos: [] });
    await page.goto("/");
    const add = button(page, "添加仓库");
    await expect(add).toBeVisible();
    await shot(page, "empty");
    await add.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog").locator("input").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(add).toBeFocused();
  });
});
