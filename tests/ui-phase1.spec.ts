import { expect, test, type Page } from "@playwright/test";
import { createTranslator, isAppLanguage } from "../src/lib/i18n";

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

    const invokeCalls = { update: [] as number[], log: [] as string[] };
    (window as unknown as { __gvmtInvokeCalls: typeof invokeCalls }).__gvmtInvokeCalls = invokeCalls;

    // 「落后」不是常量而是可变的后端事实，用例必须能控制它，否则「更新后提示条该消失」
    // 这类断言无从写起。detailsAfterUpdate 是给「重查结果真的画上去了」用的：
    // 设了它，更新之后的查询会换一句文案 —— 只断言「提示条还在」无法区分
    // 「重查结果被渲染」与「旧状态压根没被清掉」。
    // hasUpdatesByRepo / checkDelayMsByRepo 供「切走仓库后迟到的结果」用例按仓库定制。
    const remoteUpdates = {
      hasUpdates: true,
      stayBehindAfterUpdate: false,
      detailsAfterUpdate: null as string | null,
      updated: false,
      hasUpdatesByRepo: {} as Record<number, boolean>,
      checkDelayMsByRepo: {} as Record<number, number>,
    };
    (window as unknown as { __gvmtRemoteUpdates: typeof remoteUpdates }).__gvmtRemoteUpdates = remoteUpdates;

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
            // 后端按 VCS 给不同文案（Git 是「远端有新的提交」），mock 里统一用 SVN 那句
            case "check_remote_updates": {
              const checkId = args.id as number;
              invokeCalls.log.push(`check:${checkId}`);
              const delay = remoteUpdates.checkDelayMsByRepo[checkId] ?? 0;
              if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
              invokeCalls.log.push(`check-done:${checkId}`);
              return {
                hasUpdates: remoteUpdates.hasUpdatesByRepo[checkId] ?? remoteUpdates.hasUpdates,
                details:
                  remoteUpdates.updated && remoteUpdates.detailsAfterUpdate
                    ? remoteUpdates.detailsAfterUpdate
                    : "服务器端有新的提交",
              };
            }
            case "update_repository":
              invokeCalls.update.push(args.id as number);
              invokeCalls.log.push(`update:${args.id as number}`);
              remoteUpdates.updated = true;
              // 默认更新即追平；用例可要求后端「更新完仍报告落后」（受限深度的更新）
              if (!remoteUpdates.stayBehindAfterUpdate) remoteUpdates.hasUpdates = false;
              return [];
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

// 「裸 .repo-dot」的兜底色（styles.css 的 `background: var(--subtle)`）必须现场量：
// 期 2 会改 --subtle 的 token 值，把它的解析值写死会让下面的 `!== 常量` 恒真、用例静默空转。
// 探针与读数在同一次 evaluate 内完成，取的是同一份样式表、同一个主题。

test("工具栏状态灯随仓库可用性变色", async ({ page }) => {
  await page.goto("/");
  const dot = page.locator(".command-info .repo-dot").first();
  await expect(dot).toBeVisible();
  const colors = await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>(".command-info");
    if (!host) throw new Error("命令栏未渲染");
    const actual = host.querySelector<HTMLElement>(".repo-dot");
    if (!actual) throw new Error("状态灯未渲染");
    const probe = document.createElement("span");
    probe.className = "repo-dot";
    host.appendChild(probe);
    const fallback = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { actual: getComputedStyle(actual).backgroundColor, fallback };
  });
  expect(colors.actual, "状态灯命中 .repo-dot 兜底色，说明 CommandBar 上的类没有对应样式").not.toBe(colors.fallback);
  expect(colors.actual).not.toBe("rgba(0, 0, 0, 0)");
});

test("工具栏状态灯的 ready 与 warning 变体解析出不同颜色", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".command-info")).toBeVisible();
  // ready 与 warning 必须解析出不同的背景色、且都不等于兜底色，否则说明其中一个类没定义。
  // 每个变体都换一个新探针：.repo-dot 上有 150ms 的 background 过渡，复用同一个元素
  // 会读到过渡中的插值色，把三个变体都量成同一份基线。
  const colors = await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>(".command-info");
    if (!host) throw new Error("命令栏未渲染");
    const readVariant = (variant: string) => {
      const probe = document.createElement("span");
      probe.className = `repo-dot ${variant}`.trim();
      host.appendChild(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    };
    return { fallback: readVariant(""), ready: readVariant("ready"), warning: readVariant("warning") };
  });
  expect(colors.ready).not.toBe(colors.fallback);
  expect(colors.warning).not.toBe(colors.fallback);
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

// 长地址必须是省略号截断（放不下就裁掉、末尾显示 …），而不是 overflow-x:auto 那套：
// 后者会在行内挤出一条 4px 高的横向滚动条，看上去像多了一行。
test("远端地址过长时以省略号截断，不再内嵌横向滚动条", async ({ page }) => {
  await page.goto("/");
  // Selection backup 是 mock 里远端地址最长的仓库（解码后约 400px，放不进 366px 的 dd）
  await page.getByRole("button", { name: /Selection backup/ }).click();

  const urlText = page.locator(".main-thread .remote-url-text");
  await expect(urlText).toBeVisible();

  const box = await urlText.evaluate((el) => {
    const style = getComputedStyle(el);
    // 用同字体的绝对定位探针量出文本的自然宽度：确认这条地址真的放不下，
    // 否则省略号断言会毫无意义地通过
    const probe = document.createElement("span");
    probe.textContent = el.textContent ?? "";
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    probe.style.whiteSpace = "nowrap";
    probe.style.fontFamily = style.fontFamily;
    probe.style.fontSize = style.fontSize;
    probe.style.fontWeight = style.fontWeight;
    probe.style.letterSpacing = style.letterSpacing;
    el.parentElement!.appendChild(probe);
    const naturalWidth = probe.getBoundingClientRect().width;
    probe.remove();

    return {
      naturalWidth,
      clientWidth: el.clientWidth,
      textOverflow: style.textOverflow,
      whiteSpace: style.whiteSpace,
      overflowX: style.overflowX,
    };
  });

  // 前提：这条地址确实放不下，否则后面三条断言会毫无意义地通过
  expect(box.naturalWidth, "地址没超出容器宽度，这条用例测不到省略号").toBeGreaterThan(box.clientWidth + 1);
  expect(box.whiteSpace).toBe("nowrap");
  expect(box.textOverflow).toBe("ellipsis");
  expect(box.overflowX).toBe("hidden");
});

// 图标按钮没有可见文字，可访问名只能来自 aria-label 或 title。
// 单靠 toHaveAccessibleName 验不了 aria-label：title 是合法的可访问名兜底来源，
// 删掉 aria-label 这条断言照样通过（Task 3 的 RED 输出里收到的值正是来自 title）。
// 所以这里直接断言 aria-label 属性本身，可访问名断言只作为附带的一致性检查。
test("远端地址复制按钮提供可访问名", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();

  const copyButton = page.locator(".main-thread .remote-url-copy");
  await expect(copyButton).toBeVisible();
  await expect(copyButton).toHaveAttribute("aria-label", "复制远端地址");
  await expect(copyButton).toHaveAccessibleName("复制远端地址");
});

/* ── Task 4: 工具栏纯图标按钮的可访问名 ── */

// 同时含图标与文字的按钮靠 textContent 就有可访问名，不属于本用例范围
async function readIconOnlyButtons(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLButtonElement>(".command-bar button"))
      .filter((el) => el.querySelector("svg") && !(el.textContent ?? "").trim())
      .map((el) => ({
        label: el.getAttribute("aria-label"),
        title: el.getAttribute("title"),
        html: el.outerHTML.replace(/\s+/g, " ").slice(0, 140),
      })),
  );
}

// 期望值取自应用自己的 i18n 表，避免用例把某一种语言的文案写死
async function commandBarLabels(page: Page) {
  const lang = await page.evaluate(() => document.documentElement.lang);
  const t = createTranslator(isAppLanguage(lang) ? lang : "zh-CN");
  return [t("command.refreshStatus"), t("command.log"), t("command.ignore"), t("command.openFolder"), t("activity.settings")];
}

// 断言读的是 aria-label 属性本身，而不是「算出来的可访问名」——
// title 同样是合法的可访问名来源，用 toHaveAccessibleName 会被 title 兜底、永远通过。
async function expectIconButtonsLabelled(page: Page, expected: string[], where: string) {
  const buttons = await readIconOnlyButtons(page);
  expect(buttons, `${where}：纯图标按钮数量与预期（刷新/历史/忽略/打开文件夹/设置）不符，用例会空转或漏测`).toHaveLength(5);
  for (const button of buttons) {
    expect(button.label, `${where}：纯图标按钮缺少 aria-label：${button.html}`).toBeTruthy();
    expect(button.label, `${where}：aria-label 与 title 不同源：${button.html}`).toBe(button.title);
  }
  expect(buttons.map((button) => button.label).sort()).toEqual([...expected].sort());
}

test("工具栏纯图标按钮都带 aria-label", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".command-bar")).toBeVisible();
  const expected = await commandBarLabels(page);

  // 打开页面默认选中 mock 的第一个仓库（SVN），日志按钮走 handleOpenSvnLog 那一支
  await expect(page.locator(".command-repo-name")).toHaveText("Selection backup");
  await expectIconButtonsLabelled(page, expected, "SVN 仓库");

  // 日志按钮是 git / svn 两支互斥三元，onClick 行为不同（handleOpenGitLog vs handleOpenSvnLog），
  // 换一个 git 仓库才能覆盖另一支（仓库列表按名称排序，不能用 nth 定位）
  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await expect(page.locator(".command-repo-name")).toHaveText("GVMT");
  await expectIconButtonsLabelled(page, expected, "Git 仓库");
});

/* ── Task 5: 右栏去掉重复标题 ── */

test("右栏内不重复渲染面板标题", async ({ page }) => {
  await page.goto("/");
  // 前提：面板真的渲染出来了，否则下面的计数断言是空转的绿灯。
  // 只断言 .changes-pane 不够——本次最自然的过度删除形态（删标题时把 .changes-header-row
  // 或整个 .view-toggle 一起删掉）它照样绿，所以前提落在留存的视图切换上。
  await expect(page.locator(".changes-header-row .view-toggle")).toBeVisible();
  // 面板内部不应再有自己的标题元素，标题只由 tab 承担
  await expect(page.locator(".changes-title")).toHaveCount(0);
});

// 视图切换全仓库没有别的引用，树形渲染路径也仅此一处：点一下树形按钮，
// 必须真的切到 TreeView 那一支，而不是只换了个 active 类。
test("右栏切到树形视图后渲染变更树", async ({ page }) => {
  await page.goto("/");
  // 前提：平铺视图已渲染出变更行，否则下面的树断言可能只是在空列表上成立
  await expect(page.locator(".changes-pane .change-row").first()).toBeVisible();
  await expect(page.locator(".changes-pane .change-tree")).toHaveCount(0);

  const lang = await page.evaluate(() => document.documentElement.lang);
  const t = createTranslator(isAppLanguage(lang) ? lang : "zh-CN");
  await page.locator(`.changes-pane .view-toggle-btn[aria-label="${t("changes.treeView")}"]`).click();
  await expect(page.locator(".changes-pane .change-tree")).toBeVisible();

  // 切回平铺：两个按钮各自接在 viewMode 的一个分支上，不是只加了个 class
  await page.locator(`.changes-pane .view-toggle-btn[aria-label="${t("changes.flatView")}"]`).click();
  await expect(page.locator(".changes-pane .change-tree")).toHaveCount(0);
  await expect(page.locator(".changes-pane .change-row").first()).toBeVisible();
});

/* ── Task 6: 空状态统一 ── */

// 期望值取自应用自己的 i18n 表，避免用例把某一种语言的文案写死
async function changesEmptyCopy(page: Page) {
  const lang = await page.evaluate(() => document.documentElement.lang);
  const t = createTranslator(isAppLanguage(lang) ? lang : "zh-CN");
  return {
    clean: t("changes.emptyClean"),
    noMatch: t("changes.emptyNoMatch"),
    refreshStatus: t("command.refreshStatus"),
  };
}

// 两种空状态的文案都只来自面板里那一个 .empty-state
async function changesEmptyTitle(page: Page) {
  const title = page.locator(".changes-pane .empty-state h3");
  await expect(title).toHaveCount(1);
  return (await title.textContent())?.trim() ?? "";
}

// 只包一层 tests 里已有的 mock bridge：把 get_repository_status 的返回改成空变更列表，
// 让 ChangesPane 落到「仓库本身没有变更」那一支（不复制 bridge）
async function stubEmptyRepositoryStatus(page: Page) {
  await page.evaluate(() => {
    type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;
    const host = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } };
    const original = host.__TAURI_INTERNALS__.invoke;
    host.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const result = await original(command, args);
      if (command !== "get_repository_status") return result;
      return {
        ...(result as Record<string, unknown>),
        clean: true,
        changes: [],
        summary: { total: 0, added: 0, modified: 0, deleted: 0, untracked: 0, conflicted: 0 },
      };
    };
  });
}

test("右栏「筛选无结果」与「仓库无变更」不是同一句空状态", async ({ page }) => {
  await page.goto("/");
  const empty = await changesEmptyCopy(page);
  // 前提：默认 mock 有变更文件，否则第一次读到的就是「仓库无变更」，用例会空转
  await expect(page.locator(".changes-pane .change-row").first()).toBeVisible();

  await page.locator(".changes-pane input").fill("zzz-没有这个文件");
  const noMatch = await changesEmptyTitle(page);

  // 右栏自身没有内边距（header 与列表各自内缩），空状态必须自己让出这条留白，
  // 否则文案会贴死在面板左边缘
  const inset = await page.locator(".changes-pane .empty-state h3").evaluate((el) => {
    const pane = el.closest(".changes-pane")!;
    return el.getBoundingClientRect().left - pane.getBoundingClientRect().left;
  });
  expect(inset, "空状态文案贴死在面板左边缘").toBeGreaterThanOrEqual(8);

  await page.locator(".changes-pane input").fill("");
  await expect(page.locator(".changes-pane .change-row").first()).toBeVisible();

  await stubEmptyRepositoryStatus(page);
  await page.locator(`.command-bar button[aria-label="${empty.refreshStatus}"]`).click();
  const clean = await changesEmptyTitle(page);

  expect(noMatch, "两种空状态显示同一句话，用户无法区分").not.toBe(clean);
  expect(noMatch).toBe(empty.noMatch);
  expect(clean).toBe(empty.clean);
});

// .review-empty 与 .changes-empty 共用选择器列表，本任务只摘掉 .changes-empty 那一半。
// .review-empty 只在「没有选中仓库」时渲染，正常流程走不到，所以挂探针量解析结果：
// 一旦连它一起删掉，display / min-height 立刻退回 div 的默认值，h3 / p 也会退回默认字号。
test("删除 .changes-empty 后 .review-empty 的样式仍然生效", async ({ page }) => {
  await page.goto("/");
  const style = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.className = "review-empty";
    probe.innerHTML = "<h3>标题</h3><p>描述</p>";
    document.body.appendChild(probe);
    const own = getComputedStyle(probe);
    const heading = getComputedStyle(probe.querySelector("h3")!);
    const paragraph = getComputedStyle(probe.querySelector("p")!);
    const result = {
      display: own.display,
      placeContent: own.placeContent,
      minHeight: own.minHeight,
      headingFontSize: heading.fontSize,
      paragraphFontSize: paragraph.fontSize,
    };
    probe.remove();
    return result;
  });
  expect(style.display).toBe("grid");
  expect(style.placeContent).toBe("center");
  expect(style.minHeight).toBe("210px");
  expect(style.headingFontSize).toBe("16px");
  expect(style.paragraphFontSize, "共享选择器列表里的 .review-empty p 规则被删掉了").toBe("14px");
});

/* ── Task 7: revision 单一数据源 ── */

// 默认 bridge 的 svn_log_command 落到 catch-all，返回的不是数组，面板因此永远解析不出 revision。
// 这里只补这一条命令的真实返回，让「面板拿到过最新版本号」这个前提成立（不复制 bridge）。
async function stubSvnLog(page: Page, revision: number) {
  await page.evaluate((headRevision) => {
    type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;
    const host = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } };
    const original = host.__TAURI_INTERNALS__.invoke;
    host.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const result = await original(command, args);
      if (command !== "svn_log_command") return result;
      return args.id === 1
        ? [{ revision: headRevision, author: "alice", date: "2026-04-30T10:00:00Z", message: "head" }]
        : [];
    };
  }, revision);
}

// 信息卡的版本值拆成两行：工作副本 = branchOrRevision，仓库最新 = App 层 map（解析不到则为「未检测到」）。
// 命令栏读的是同一份 map 并回退到 branchOrRevision，所以它要么等于「仓库最新」、要么等于「工作副本」，
// 出现第三个数就是分叉。两处是两个独立的 DOM 位置，必须逐处比对。
async function expectRevisionAgrees(page: Page, workCopy: string, remoteLatest: string | null) {
  const lang = await page.evaluate(() => document.documentElement.lang);
  const t = createTranslator(isAppLanguage(lang) ? lang : "zh-CN");
  await expect(page.locator(".main-thread .meta-branch"), "信息卡·工作副本").toHaveText(workCopy);
  await expect(page.locator(".main-thread .meta-latest"), "信息卡·仓库最新").toHaveText(remoteLatest ?? t("review.notDetected"));
  await expect(page.locator(".cmd-rev-btn"), "命令栏版本号").toHaveText(remoteLatest ?? workCopy);
}

test("切换仓库后命令栏与信息卡的版本号同源", async ({ page }) => {
  await page.goto("/");
  await stubSvnLog(page, 689);

  // 走到「svn 仓库已解析出最新版本号」这一步：先切走再切回，让面板带着 stub 重新拉一次日志
  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await page.locator(".repo-item").filter({ hasText: "Selection backup" }).click();
  // 前提：两行真的各显示各的（工作副本是记录里的 101、仓库最新是 map 里的 r689），否则断言只是在空转
  await expectRevisionAgrees(page, "101", "r689");

  // 切到 git 仓库：没有 svn 版本号 —— 「仓库最新」回退成「未检测到」，
  // 命令栏与「工作副本」一起回退到 branchOrRevision，且 map 里不能残留上一个仓库的 r689
  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await expect(page.locator(".command-repo-name")).toHaveText("GVMT");
  await expectRevisionAgrees(page, "main", null);
});

/* ── Task 8: 活动栏按职责分组 ── */

// 期望值取自应用自己的 i18n 表，避免用例把某一种语言的文案写死
async function railCopy(page: Page) {
  const lang = await page.evaluate(() => document.documentElement.lang);
  const t = createTranslator(isAppLanguage(lang) ? lang : "zh-CN");
  return {
    toggles: [
      t("activity.repositories"),
      t("activity.files"),
      t("activity.changes"),
      t("activity.review"),
    ],
    actions: [t("activity.theme"), t("activity.settings")],
  };
}

// 按所在 .rail-group 分组返回每个按钮的文案与 aria-pressed
async function readRailGroups(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".rail-nav .rail-group")).map((group) =>
      Array.from(group.querySelectorAll<HTMLButtonElement>("button")).map((button) => ({
        text: (button.textContent ?? "").trim(),
        pressed: button.getAttribute("aria-pressed"),
      })),
    ),
  );
}

test("活动栏把四个视图开关与两个动作分成两组", async ({ page }) => {
  await page.goto("/");
  const nav = page.locator(".rail-nav");
  await expect(nav).toBeVisible();
  // 前提：六个按钮都在，否则下面的分组断言只是在空集上成立
  await expect(nav.locator("button.rail-button")).toHaveCount(6);

  const expected = await railCopy(page);
  const groups = await readRailGroups(page);
  expect(groups, "活动栏没有拆出两个 .rail-group").toHaveLength(2);
  expect(groups[0].map((button) => button.text), "第一组应是四个视图开关").toEqual(expected.toggles);
  expect(groups[1].map((button) => button.text), "第二组应是两个动作按钮").toEqual(expected.actions);

  // 视图开关是开关，必须有 aria-pressed；主题/设置是动作，带开关语义会误导读屏
  for (const button of groups[0]) {
    expect(["true", "false"], `${button.text} 缺少 aria-pressed`).toContain(button.pressed);
  }
  for (const button of groups[1]) {
    expect(button.pressed, `${button.text} 是动作按钮，不该带 aria-pressed`).toBeNull();
  }

  const divider = nav.locator(".rail-divider");
  await expect(divider).toHaveCount(1);
  await expect(divider).toHaveAttribute("role", "separator");

  // 分隔元素夹在两组之间：DOM 顺序与渲染位置都要成立
  const order = await nav.evaluate((el) =>
    Array.from(el.children).map((child) => child.className.trim()),
  );
  expect(order, "rail-nav 的子元素顺序应是 组 / 分隔线 / 组").toEqual([
    "rail-group",
    "rail-divider",
    "rail-group",
  ]);

  const layout = await nav.evaluate((el) => {
    const [toggles, actions] = Array.from(el.querySelectorAll<HTMLElement>(".rail-group"));
    const line = el.querySelector<HTMLElement>(".rail-divider")!;
    const last = toggles.querySelector<HTMLElement>("button:last-child")!;
    const next = actions.querySelector<HTMLElement>("button:first-child")!;
    const box = line.getBoundingClientRect();
    const style = getComputedStyle(line);
    const groupStyle = getComputedStyle(toggles);
    return {
      between: box.top >= last.getBoundingClientRect().bottom && box.bottom <= next.getBoundingClientRect().top,
      width: style.width,
      height: style.height,
      background: style.backgroundColor,
      groupDisplay: groupStyle.display,
      groupDirection: groupStyle.flexDirection,
    };
  });
  expect(layout.between, "分隔线没有落在「评审」与「主题」之间").toBe(true);
  // 没吃到 .rail-divider 规则时它就是个 0×0 的透明空 div，这条断言才管得住
  expect(layout.width).toBe("20px");
  expect(layout.height).toBe("1px");
  expect(layout.background).not.toBe("rgba(0, 0, 0, 0)");
  expect(layout.groupDisplay).toBe("flex");
  expect(layout.groupDirection).toBe("column");
});

// 硬编码的「打开主题设置 / 主题」在中文界面下与 i18n 文案同值，只有切到英文才照得出真假
test("主题按钮的文案与 tooltip 随语言切换走 i18n", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("gvmt-settings", JSON.stringify({ language: "en-US" })));
  await page.reload();
  // 前提：真的切到了英文，否则读到的还是中文，断言会毫无意义地通过
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");

  // 主题图标是活动栏里唯一带 <circle> 的图标（其余都是纯 <path>），
  // 用它在改造前后指向同一个按钮，不依赖会被本任务改动的分组结构
  const themeButton = page.locator(".rail-nav button").filter({ has: page.locator("circle") });
  await expect(themeButton, "活动栏里按图标找不到唯一的主题按钮").toHaveCount(1);

  const expected = await railCopy(page);
  await expect(themeButton.locator("small")).toHaveText(expected.actions[0]);
  await expect(themeButton).toHaveAttribute("title", expected.actions[0]);
});

test("分组后视图开关与动作按钮各自仍然生效", async ({ page }) => {
  await page.goto("/");
  const toggles = page.locator(".rail-group").first().locator("button");
  const actions = page.locator(".rail-group").last().locator("button");
  await expect(toggles).toHaveCount(4);
  await expect(actions).toHaveCount(2);

  // 「评审」开关点两下：关掉再打开，aria-pressed 必须跟着翻转（onClick 没被分组搬错）
  const review = toggles.nth(3);
  await expect(review).toHaveAttribute("aria-pressed", "true");
  await review.click();
  await expect(review).toHaveAttribute("aria-pressed", "false");
  await review.click();
  await expect(review).toHaveAttribute("aria-pressed", "true");

  // 两个动作仍分别打开各自的面板
  await actions.nth(0).click();
  await expect(page.locator(".theme-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".theme-dialog")).toBeHidden();

  await actions.nth(1).click();
  await expect(page.locator(".settings-dialog")).toBeVisible();
});

/* ── Task 9: 卡片由拖拽排序改为可折叠 ── */

// 主区四张卡片的 id、各自内容面板的根类名与标题用的 i18n 键。
// 折叠断言一律按 data-card-id 定位：右栏也有 .status-panel 同名的面板类。
const MAIN_CARDS = [
  { id: "repo-summary", panel: ".repository-summary-panel", titleKey: "review.repoInfo" },
  { id: "file-browser", panel: ".file-browser-panel", titleKey: "browser.title" },
  { id: "status", panel: ".status-panel", titleKey: "status.workspaceStatus" },
  { id: "operation", panel: ".operation-panel", titleKey: "operation.recent" },
] as const;

const card = (page: Page, id: string) => page.locator(`.main-thread [data-card-id="${id}"]`);
const cardToggle = (page: Page, id: string) => card(page, id).locator(".card-collapse-toggle");

// 期望值取自应用自己的 i18n 表，避免用例把某一种语言的文案写死
async function cardTitles(page: Page) {
  const lang = await page.evaluate(() => document.documentElement.lang);
  const t = createTranslator(isAppLanguage(lang) ? lang : "zh-CN");
  return Object.fromEntries(MAIN_CARDS.map((entry) => [entry.id, t(entry.titleKey)])) as Record<string, string>;
}

test("主区四张卡片按固定顺序排列，各自带折叠开关", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();

  // 前提：四张卡片的内容都真的渲染出来了，否则下面的存在性断言只是空转
  for (const entry of MAIN_CARDS) {
    await expect(card(page, entry.id).locator(entry.panel), `${entry.id} 的内容面板没有渲染`).toBeVisible();
  }

  const ids = await page
    .locator(".main-thread .collapsible-card")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-card-id")));
  expect(ids, "主区卡片的顺序不再是固定的四张").toEqual(MAIN_CARDS.map((entry) => entry.id));

  const titles = await cardTitles(page);
  for (const entry of MAIN_CARDS) {
    const toggle = cardToggle(page, entry.id);
    await expect(toggle, `${entry.id} 没有折叠开关`).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle, `${entry.id} 的折叠开关文案不是它的标题`).toHaveText(titles[entry.id]);
  }

  // 拖拽排序的遗迹：把手与拖拽容器都不该再出现（16px 的隐藏把手是主区空白来源）
  await expect(page.locator(".main-thread .card-header-bar")).toHaveCount(0);
  await expect(page.locator(".main-thread .card-drag-handle")).toHaveCount(0);
  await expect(page.locator(".main-thread .draggable-card")).toHaveCount(0);
});

test("点击折叠开关收起内容，再点恢复", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();

  const statusCard = card(page, "status");
  const toggle = cardToggle(page, "status");
  const panel = statusCard.locator(".status-panel");
  const chevron = toggle.locator(".card-chevron");
  await expect(panel).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(panel, "折叠后内容区还在 DOM 里").toHaveCount(0);
  await expect(chevron, "折叠后箭头没有转向").toHaveCSS("transform", "matrix(0, -1, 1, 0, 0, 0)");
  // 卡片本身不能跟着消失，否则用户没法再展开
  await expect(statusCard).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toBeVisible();
  await expect(chevron, "展开后箭头没有转回来").toHaveCSS("transform", "none");
});

test("折叠状态在同一会话内保持，切换仓库后仍折叠", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").filter({ hasText: "Selection backup" }).click();

  const browserPanel = card(page, "file-browser").locator(".file-browser-panel");
  await expect(browserPanel).toBeVisible();
  await cardToggle(page, "file-browser").click();
  await expect(browserPanel).toHaveCount(0);

  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await expect(page.locator(".command-repo-name")).toHaveText("GVMT");
  // 前提：切换仓库后主区照常渲染，说明下面读到的是「这一张牌仍折叠」而不是整块主区空掉
  await expect(card(page, "status").locator(".status-panel")).toBeVisible();
  await expect(cardToggle(page, "file-browser")).toHaveAttribute("aria-expanded", "false");
  await expect(browserPanel, "切换仓库后折叠状态被重置").toHaveCount(0);
});

// 卡片标题走 i18n：中文界面下与硬编码文案同值，只有切到英文才照得出真假
test("卡片标题随语言切换走 i18n", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("gvmt-settings", JSON.stringify({ language: "en-US" })));
  await page.reload();
  // 前提：真的切到了英文，否则读到的还是中文，断言会毫无意义地通过
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");

  const titles = await cardTitles(page);
  for (const entry of MAIN_CARDS) {
    await expect(cardToggle(page, entry.id), `${entry.id} 的标题没有走 i18n`).toHaveText(titles[entry.id]);
  }
});

// 只统计可见文本节点：aria-label / title 里的同名串不算「显示了两遍」，
// 折叠后没渲染的内容区自然也不会被数到
async function countVisibleText(page: Page, scope: string, text: string) {
  return page.evaluate(
    ([selector, needle]) => {
      const root = document.querySelector(selector);
      if (!root) return -1;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let count = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if ((node.textContent ?? "").trim() !== needle) continue;
        if (node.parentElement && node.parentElement.getClientRects().length > 0) count += 1;
      }
      return count;
    },
    [scope, text] as const,
  );
}

// 裁定：折叠开关承担卡片唯一的标题，面板里不再渲染自己的标题。
// 这张卡片必须被拦住 —— 它正是「同一句话显示两遍」的回归现场。
test("每张卡片的标题在整页只出现一次", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();
  const titles = await cardTitles(page);

  // 前提：四张卡片与各自的标题元素都渲染出来了，否则下面的计数会退化成「0 == 0」的空转绿灯
  await expect(page.locator(".main-thread .collapsible-card")).toHaveCount(MAIN_CARDS.length);
  for (const entry of MAIN_CARDS) {
    await expect(card(page, entry.id), `${entry.id} 卡片没有渲染`).toBeVisible();
    await expect(card(page, entry.id).locator("h3.card-heading"), `${entry.id} 没有标题元素`).toBeVisible();
  }

  for (const entry of MAIN_CARDS) {
    const title = titles[entry.id];
    expect(title, `${entry.id} 的标题文案是空的，计数断言会空转`).not.toBe("");
    expect(await countVisibleText(page, "body", title), `「${title}」在整页出现了多次`).toBe(1);
  }
});

// 裁定 1 的验收点：标题必须是 heading（三级标题里嵌可展开按钮），不能降级成光秃秃的 button。
// tests/app.spec.ts:193 正是用 getByRole("heading", { name: "文件浏览" }) 锚定这张卡片的，
// 那条既有用例未作任何改动且仍通过，就是这条裁定的验收。
test("卡片标题是可导航的 heading，且 heading 与按钮都能按标题名命中", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();
  const titles = await cardTitles(page);

  for (const entry of MAIN_CARDS) {
    const title = titles[entry.id];
    // 前提：卡片渲染出来了
    await expect(card(page, entry.id)).toBeVisible();
    await expect(page.getByRole("heading", { name: title }), `${entry.id} 的标题不是 heading`).toHaveCount(1);
    await expect(page.getByRole("button", { name: title }), `${entry.id} 的标题不是按钮`).toHaveCount(1);
    // 二者是同一个控件：按钮嵌在 heading 里，不是两个并列元素
    await expect(card(page, entry.id).locator("h3.card-heading > .card-collapse-toggle")).toHaveCount(1);
  }
});

// 裁定 2：仓库身份收敛到命令栏，信息卡不再重复名称与 VCS 徽章
test("信息卡不再重复仓库名称与 VCS 徽章", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();

  const summary = card(page, "repo-summary");
  await expect(summary.locator(".repository-summary-panel")).toBeVisible();

  // 前提：命令栏确实显示了仓库名，否则下面的「不在卡里」断言无从谈起
  const name = ((await page.locator(".command-repo-name").textContent()) ?? "").trim();
  expect(name, "命令栏没有读出仓库名，断言会空转").not.toBe("");

  expect(await countVisibleText(page, '.main-thread [data-card-id="repo-summary"]', name), "信息卡又显示了一遍仓库名").toBe(0);
  await expect(summary.locator(".status-pill"), "信息卡又显示了一遍 VCS 徽章").toHaveCount(0);
});

/* ── Task 10: 落后提示条从主区顶部横幅迁进「仓库信息」卡 ── */

// 期望值取自应用自己的 i18n 表，避免用例把某一种语言的文案写死。
// details 直接写死 mock 里的返回值：它来自 Rust 后端，不经过 i18n。
async function behindCopy(page: Page) {
  const lang = await page.evaluate(() => document.documentElement.lang);
  const t = createTranslator(isAppLanguage(lang) ? lang : "zh-CN");
  return {
    updateNow: t("notification.updateNow"),
    // 共用键（更新通知浮层也用）：只用来确认两者文案确实不同，按钮断言才有分辨力
    update: t("notification.update"),
    notDetected: t("review.notDetected"),
    details: "服务器端有新的提交",
    behind: (count: number) => t("notification.behind", { count }),
  };
}

const behindBar = (page: Page) => card(page, "repo-summary").locator(".repository-summary-panel .remote-behind-bar");

// mock bridge 里 update_repository 会把自己的 id 记在这本账上
async function readUpdateCalls(page: Page) {
  return page.evaluate(
    () => (window as unknown as { __gvmtInvokeCalls?: { update: number[] } }).__gvmtInvokeCalls?.update ?? [],
  );
}

// mock bridge 还按调用顺序记账：只断言「提示条还在」是空转 ——
// 旧状态压根没被清掉时提示条同样在。必须另外证明更新之后确实重查过。
async function readInvokeLog(page: Page) {
  return page.evaluate(
    () => (window as unknown as { __gvmtInvokeCalls?: { log: string[] } }).__gvmtInvokeCalls?.log ?? [],
  );
}

async function waitForCheckAfterUpdate(page: Page, repoId: number) {
  await expect
    .poll(
      async () => {
        const log = await readInvokeLog(page);
        const updateAt = log.lastIndexOf(`update:${repoId}`);
        const checkAt = log.lastIndexOf(`check:${repoId}`);
        return updateAt >= 0 && checkAt > updateAt;
      },
      { message: "更新结束后没有重查落后状态（check_remote_updates 应当排在 update_repository 之后）" },
    )
    .toBe(true);
}

const toolbarUpdateButton = (page: Page) => page.locator(".command-actions .cmd-btn-accent");
// 侧栏按名字排序（GVMT 在前），别拿 .repo-item 的下标当仓库 id 用
const selectRepo = async (page: Page, name: string) => {
  await page.locator(".repo-item").filter({ hasText: name }).click();
  await expect(page.locator(".command-repo-name")).toHaveText(name);
};

test("落后提示渲染在仓库信息卡内，顶部不再有整条横幅", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();

  const bar = behindBar(page);
  await expect(bar).toBeVisible();
  // 整页只该有这一条：顶部横幅若回归，这里会数到 2
  await expect(page.locator(".remote-behind-bar")).toHaveCount(1);
  // 顶部横幅的两个结构特征：.workspace 的直接子元素、命令栏的兄弟节点
  await expect(page.locator(".workspace > .remote-behind-bar"), "提示条又回到了主区顶部的全宽位置").toHaveCount(0);
  await expect(page.locator(".command-bar ~ .remote-behind-bar"), "提示条又挂回了命令栏下方").toHaveCount(0);

  // 卡内不再需要外间距（旧横幅靠 margin: 8px 0 与上下内容拉开）
  const margins = await bar.evaluate((el) => {
    const style = getComputedStyle(el);
    return { top: style.marginTop, bottom: style.marginBottom };
  });
  expect(margins.top, "卡内提示条仍带着旧横幅的外间距").toBe("0px");
  expect(margins.bottom, "卡内提示条仍带着旧横幅的外间距").toBe("0px");

  // 长文案必须仍然收窄成省略号，而不是把卡片撑破
  const textStyle = await bar.locator(".remote-behind-text").evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      whiteSpace: style.whiteSpace,
      textOverflow: style.textOverflow,
      overflowX: style.overflowX,
      flexGrow: style.flexGrow,
      minWidth: style.minWidth,
    };
  });
  expect(textStyle.whiteSpace).toBe("nowrap");
  expect(textStyle.textOverflow).toBe("ellipsis");
  expect(textStyle.overflowX).toBe("hidden");
  expect(textStyle.flexGrow).toBe("1");
  expect(textStyle.minWidth).toBe("0px");
});

test("能算出落后版本数时提示带具体数字，点「更新」走更新命令", async ({ page }) => {
  await page.goto("/");
  await stubSvnLog(page, 689);
  // 走到「svn 仓库已解析出最新版本号」这一步：先切走再切回，让面板带着 stub 重新拉一次日志
  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await page.locator(".repo-item").filter({ hasText: "Selection backup" }).click();

  // 前提：两个版本号都真的显示出来了，否则下面的数字断言无从谈起
  await expect(page.locator(".main-thread .meta-branch"), "信息卡·工作副本").toHaveText("101");
  await expect(page.locator(".main-thread .meta-latest"), "信息卡·仓库最新").toHaveText("r689");

  const copy = await behindCopy(page);
  const bar = behindBar(page);
  // 101 与 r689 都能解析成数字：689 - 101 = 588
  await expect(bar.locator(".remote-behind-text"), "落后版本数不是两个版本号之差").toHaveText(copy.behind(588));

  const button = bar.locator(".remote-behind-update-btn");
  expect(copy.updateNow, "两个键的文案相同，下面的按钮断言分辨不出用了哪个键").not.toBe(copy.update);
  await expect(button, "按钮没有走这条提示专用的 notification.updateNow").toHaveText(copy.updateNow);
  expect(await readUpdateCalls(page), "还没点按钮就已经发出了更新命令，后面的断言会空转").toEqual([]);

  await button.click();
  await expect.poll(() => readUpdateCalls(page), "点「更新」没有发出 update_repository（仓库 id 应为当前选中的 1）").toEqual([1]);
  // 更新开始后提示条应当立刻收起，而不是留在卡里
  await expect(page.locator(".remote-behind-bar")).toHaveCount(0);
});

test("算不出版本数时提示退化为后端文案，Git 仓库也不整条消失", async ({ page }) => {
  await page.goto("/");
  await page.locator(".repo-item").first().click();
  const copy = await behindCopy(page);

  // 前提：这条 SVN 仓库没被 stub svn_log，信息卡拿不到「仓库最新」→ 数量算不出来
  await expect(page.locator(".main-thread .meta-latest"), "前提不成立：仓库最新解析出了版本号").toHaveText(copy.notDetected);

  const bar = behindBar(page);
  await expect(bar.locator(".remote-behind-text")).toHaveText(copy.details);
  await expect(bar.locator(".remote-behind-text"), "算不出数量时不该拼出带数字的文案").not.toContainText("个版本");

  // Git 仓库：branchOrRevision 是 "main"，同样算不出数量 —— 但这条提示必须还在，
  // 否则 Git 仓库会彻底失去「远端有更新」的提示
  await page.locator(".repo-item").filter({ hasText: "GVMT" }).click();
  await expect(page.locator(".command-repo-name")).toHaveText("GVMT");
  await expect(behindBar(page), "算不出数量时整条提示被隐藏了").toBeVisible();
  await expect(behindBar(page).locator(".remote-behind-text")).toHaveText(copy.details);
});

/* ── 落后提示条在更新之后必须重查（工具栏「更新」/「强制更新」/提示条按钮）── */

test("工具栏更新后后端不再报告有更新，落后提示条消失", async ({ page }) => {
  await page.goto("/");
  await selectRepo(page, "Selection backup");

  const bar = behindBar(page);
  // 前提：更新前提示条真的在（默认 mock 的查询报告落后），否则「消失」断言无从谈起
  await expect(bar, "前提不成立：更新前就没有落后提示条").toBeVisible();

  // 默认 mock：update_repository 成功后后端不再报告有更新（更新真的追平了）
  await toolbarUpdateButton(page).click();
  await expect.poll(() => readUpdateCalls(page), "点工具栏「更新」没有发出 update_repository（仓库 id 应为选中的 1）").toEqual([1]);
  await waitForCheckAfterUpdate(page, 1);

  await expect(bar, "工作副本已追平，提示条却还挂着「落后 N 个版本」——用户会以为更新没生效").toHaveCount(0);
});

test("更新后后端仍报告落后，提示条保留且显示的是重查结果", async ({ page }) => {
  await page.goto("/");
  // 受限深度的更新不一定真正追平：让后端更新完仍报告落后，并把更新之后的重查文案换掉
  await page.evaluate(() => {
    const script = (window as unknown as {
      __gvmtRemoteUpdates: { stayBehindAfterUpdate: boolean; detailsAfterUpdate: string | null };
    }).__gvmtRemoteUpdates;
    script.stayBehindAfterUpdate = true;
    script.detailsAfterUpdate = "服务器端仍有新的提交";
  });
  await selectRepo(page, "Selection backup");

  const bar = behindBar(page);
  await expect(bar.locator(".remote-behind-text"), "前提不成立：更新前就不报告落后").toHaveText("服务器端有新的提交");

  await toolbarUpdateButton(page).click();
  await expect.poll(() => readUpdateCalls(page), "点工具栏「更新」没有发出 update_repository（仓库 id 应为选中的 1）").toEqual([1]);
  await waitForCheckAfterUpdate(page, 1);

  await expect(bar, "更新后后端仍报告落后，提示条却被一并清掉了（放出「已追平」的假象）").toBeVisible();
  await expect(
    bar.locator(".remote-behind-text"),
    "提示条显示的不是重查结果，而是更新前的旧状态残留",
  ).toHaveText("服务器端仍有新的提交");
});

test("切走仓库后，上一个仓库迟到的落后检测不会写到新仓库上", async ({ page }) => {
  // 仓库 1 的检测慢 2 秒且报告落后，仓库 2 立刻返回「不落后」。
  // 结果回来时必须比对「此刻选中的是谁」—— 新加的调用点没有切仓库时清空兜底，
  // 不比对就会把切走前那个仓库的落后状态挂到当前仓库上。
  await page.addInitScript(() => {
    const script = (window as unknown as {
      __gvmtRemoteUpdates: {
        hasUpdatesByRepo: Record<number, boolean>;
        checkDelayMsByRepo: Record<number, number>;
      };
    }).__gvmtRemoteUpdates;
    script.hasUpdatesByRepo[1] = true;
    script.checkDelayMsByRepo[1] = 2000;
    script.hasUpdatesByRepo[2] = false;
  });
  await page.goto("/");
  // 启动时自动选中仓库 1（它的慢检测已经挂上路），这里切到 GVMT
  await selectRepo(page, "GVMT");

  // 前提：当前仓库自己的检测报告「不落后」，否则后面分不清提示条是谁写的
  const bar = behindBar(page);
  await expect(bar, "前提不成立：当前仓库自己的检测就报告落后").toHaveCount(0);

  // 等仓库 1 那次慢检测真的返回（mock 记的完成标记），再给 React 一拍渲染
  await expect
    .poll(async () => (await readInvokeLog(page)).includes("check-done:1"), {
      message: "仓库 1 的慢检测没有返回，用例会空转",
    })
    .toBe(true);
  await page.waitForTimeout(300);

  await expect(bar, "切走之后才回来的落后结果被写到了当前仓库上").toHaveCount(0);
});
