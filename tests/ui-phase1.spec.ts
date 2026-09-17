import { expect, test } from "@playwright/test";

// 与 tests/app.spec.ts 相同的 mock Tauri bridge：让前端脱离 Rust 后端独立渲染
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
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
            case "consume_startup_context":
              return null;
            case "get_windows_context_menu_status":
              return {
                supported: true,
                installed: false,
                executablePath: "C:\\Users\\31047\\Desktop\\GVMT\\src-tauri\\target\\debug\\gvmt.exe",
                warning: null,
              };
            case "install_windows_context_menu":
              return {
                supported: true,
                installed: true,
                executablePath: "C:\\Users\\31047\\Desktop\\GVMT\\src-tauri\\target\\debug\\gvmt.exe",
                warning: null,
              };
            case "uninstall_windows_context_menu":
              return {
                supported: true,
                installed: false,
                executablePath: "C:\\Users\\31047\\Desktop\\GVMT\\src-tauri\\target\\debug\\gvmt.exe",
                warning: null,
              };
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
              return [];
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
              return [];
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

// .repo-dot 基础规则（styles.css 的 `background: var(--subtle)`）在默认亮色主题下的解析值。
// 状态灯只有落在兜底色上，才说明 CommandBar 挂的 ready/warning 类根本没被定义。
const FALLBACK_DOT_COLOR = "rgb(120, 133, 150)";

test("工具栏状态灯随仓库可用性变色", async ({ page }) => {
  await page.goto("/");
  const dot = page.locator(".command-info .repo-dot").first();
  await expect(dot).toBeVisible();
  const bg = await dot.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg, "状态灯命中 .repo-dot 兜底色，说明 CommandBar 上的类没有对应样式").not.toBe(FALLBACK_DOT_COLOR);
  expect(bg).not.toBe("rgba(0, 0, 0, 0)");
});

test("工具栏状态灯的 ready 与 warning 变体解析出不同颜色", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".command-info")).toBeVisible();
  // ready 与 warning 必须解析出不同的背景色，否则说明其中一个类没定义
  const colors = await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>(".command-info");
    if (!host) throw new Error("命令栏未渲染");
    const readVariant = (variant: string) => {
      const probe = document.createElement("span");
      probe.className = `repo-dot ${variant}`;
      host.appendChild(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    };
    return { ready: readVariant("ready"), warning: readVariant("warning") };
  });
  expect(colors.ready).not.toBe(FALLBACK_DOT_COLOR);
  expect(colors.warning).not.toBe(FALLBACK_DOT_COLOR);
  expect(colors.ready).not.toBe(colors.warning);
});

test("主区不出现横向滚动条", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();
  const main = page.locator(".main-thread");
  await expect(main).toBeVisible();
  // 等卡片渲染出真实内容，否则量到的是空状态（min-content 只有 239px）
  await expect(page.locator(".main-thread .meta-path")).toBeVisible();
  const overflow = await main.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// 900 是 tauri.conf.json 的 minWidth：窗口缩到最小宽度时主区同样不能溢出
test("窄窗口（900px）下主区不出现横向滚动条", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/");
  await page.locator(".repo-item").first().click();
  const main = page.locator(".main-thread");
  await expect(main).toBeVisible();
  await expect(page.locator(".main-thread .meta-path")).toBeVisible();
  const overflow = await main.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// 主区在任何窗口宽度下都不该被卡片内容顶出横向滚动条。
// 1261 是两栏布局下主区最窄的宽度（>1260px 时 .workbench 才切回「主区 + 侧栏」两栏），
// 也是余量最小的已知临界点，必须留在列表里；其余宽度覆盖 minWidth(900)、
// 单栏/两栏两种布局与常见桌面尺寸。
// 页面只加载一次、仓库只选一次，循环里只改视口，避免每个宽度重复 goto。
test("选中仓库后主区在各窗口宽度下都不出现横向滚动条", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();
  const main = page.locator(".main-thread");
  await expect(main).toBeVisible();
  // 等卡片渲染出真实内容，否则量到的是空状态（min-content 只有 239px）
  await expect(page.locator(".main-thread .meta-path")).toBeVisible();

  for (const width of [900, 1100, 1200, 1250, 1261, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await main.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow, `窗口 ${width}px 时主区仍溢出 ${overflow}px`).toBeLessThanOrEqual(0);
  }
});
