import { execFileSync } from "node:child_process";
import {
  statSync,
  readdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Disposable working copies. Reuse existing commits and never create a commit or push.
export function workingCopies() {
  const root = mkdtempSync(join(tmpdir(), "huistack-e2e-"));
  const exec = (cwd, command, ...args) =>
    execFileSync(command, args, {
      cwd,
      windowsHide: true,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    }).trimEnd();
  const git = (cwd, ...args) => exec(cwd, "git", "-c", "core.quotePath=false", ...args);
  const svn = (cwd, ...args) => exec(cwd, "svn", ...args);
  const server = join(root, "svn-server");
  exec(root, "svnadmin", "create", server);
  const url = pathToFileURL(server).href;
  const repos = [];
  const add = (name, vcsType, tags, state = "") => {
    const path = join(root, name);
    if (vcsType !== "svn") {
      git(root, "clone", "-q", "--no-hardlinks", "--branch", "main", process.cwd(), path);
      if (state === "behind") git(path, "switch", "-C", "main", "HEAD~1");
      if (state === "ahead") git(path, "update-ref", "refs/remotes/origin/main", "HEAD~1");
    }
    if (vcsType !== "git") svn(root, "checkout", url, path);
    const remoteUrl = vcsType === "svn" ? url : process.cwd();
    repos.push({
      id: repos.length + 1,
      name,
      vcsType,
      tags,
      path,
      remoteUrl,
      pathExists: true,
      branchOrRevision: vcsType === "svn" ? "0" : "main",
      notes: "",
    });
    return path;
  };
  const ui = add("HuiStack Desktop", "git", "HuiStack");
  const path = join(ui, "src/hooks/useSettings.ts");
  writeFileSync(
    path,
    readFileSync(path, "utf8")
      .replace("12000", "30000")
      .replace('defaultViewMode: "flat"', 'defaultViewMode: "tree"'),
  );
  appendFileSync(join(ui, "README.md"), "\n## 工作台使用指南\n");
  git(ui, "add", "--", "README.md");
  appendFileSync(join(ui, "src/styles.css"), "\n:focus-visible { outline-offset: 2px; }\n");
  mkdirSync(join(ui, "notes"));
  writeFileSync(join(ui, "notes/keyboard.md"), "Ctrl + K  快速查找仓库\n");
  const docs = add("使用手册", "svn", "HuiStack");
  for (const name of ["guide.md", "install.md"]) {
    writeFileSync(join(docs, name), "# HuiStack\n\n安装与使用\n");
    svn(docs, "add", name);
  }
  add("HuiStack Core", "git", "HuiStack", "behind");
  add("Theme Studio", "git", "设计系统", "ahead");
  const mixed = add("组件库", "mixed", "设计系统");
  writeFileSync(join(mixed, "tokens.json"), "{}\n");
  svn(mixed, "add", "tokens.json");
  git(mixed, "add", "--", "tokens.json");
  add("发布工具", "git", "工程工具", "behind");
  add("资源索引", "svn", "工程工具");
  return {
    repos,
    git,
    svn,
    dispose: () => {
      if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith("huistack-e2e-")) {
        throw Error("Refusing to remove an unexpected test directory");
      }
      rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    },
  };
}

// Browser-only adapter for Playwright. The data, index, diffs and updates come from the CLI.
export async function connect(page, copies, layout = "modern") {
  const { repos, git, svn } = copies;
  const calls = [];
  const logs = [];
  const controls = { calls, logs, delay: 0, slowDiff: "", fail: "", onUpdate: null, onStatus: null };
  await page.exposeFunction("localVcs", async (command, args = {}) => {
    calls.push({ command, args });
    const r = repos.find((x) => x.id === args.id);
    const cwd = r?.path;
    const result = (output = "") => ({
      operation: command,
      vcsType: r.vcsType,
      success: true,
      summary: "完成",
      output,
    });
    const input = args.input;
    if (command === controls.fail) throw Error("测试故障 " + command);
    switch (command) {
      case "list_repositories":
        return repos;
      case "refresh_repository":
        return r;
      case "get_repository_revision":
        return r.branchOrRevision;
      case "get_repository_status": {
        const changes = [];
        const status = { M: "modified", A: "added", D: "deleted", "?": "untracked", C: "conflicted" };
        if (r.vcsType !== "svn") {
          for (const line of git(cwd, "status", "--porcelain", "-uall").split("\n").filter(Boolean)) {
            const path = line.slice(3).trim().replace(/^"|"$/g, "");
            if (path.startsWith(".svn/")) continue;
            const conflict = ["UU", "AA", "DD", "DU", "UD", "AU", "UA"].includes(line.slice(0, 2));
            changes.push({
              path,
              vcsType: "git",
              staged: !conflict && ![" ", "?"].includes(line[0]),
              status: conflict ? "conflicted" : status[line[0]] || status[line[1]],
              worktreeStatus: status[line[1]],
            });
          }
        }
        if (r.vcsType !== "git") {
          for (const line of svn(cwd, "status", "--quiet").split("\n").filter(Boolean)) {
            changes.push({ path: line.slice(8).trim(), vcsType: "svn", staged: false, status: status[line[0]] });
          }
        }
        const summary = { total: changes.length };
        for (const key of Object.values(status)) summary[key] = changes.filter((x) => x.status === key).length;
        const snapshot = { repositoryId: r.id, vcsType: r.vcsType, changes, clean: !changes.length, summary };
        if (controls.onStatus) await controls.onStatus(r, snapshot);
        return snapshot;
      }
      case "check_remote_updates": {
        if (r.vcsType === "svn") return { hasUpdates: false };
        const [ahead, behind] = git(cwd, "rev-list", "--left-right", "--count", "HEAD...@{u}")
          .split(/\s+/)
          .map(Number);
        return { hasUpdates: behind > 0, ahead, behind };
      }
      case "get_repository_diff": {
        if (controls.slowDiff === input.path) await new Promise((resolve) => setTimeout(resolve, 700));
        const content =
          input.status === "untracked"
            ? readFileSync(join(cwd, input.path), "utf8")
            : input.vcsType === "svn"
              ? svn(cwd, "diff", input.path)
              : git(cwd, "diff", ...(input.staged ? ["--cached"] : []), "--", input.path);
        return { repositoryId: r.id, ...input, content };
      }
      case "read_repository_file":
        return {
          repositoryId: r.id,
          path: args.relativePath,
          content: readFileSync(join(cwd, args.relativePath), "utf8"),
        };
      case "list_repository_files": {
        const path = args.relativePath || "";
        const entries = readdirSync(join(cwd, path), { withFileTypes: true })
          .filter((item) => ![".git", ".svn"].includes(item.name))
          .map((item) => {
            const stat = statSync(join(cwd, path, item.name));
            return {
              name: item.name,
              path: [path, item.name].filter(Boolean).join("/"),
              size: stat.size,
              modifiedAt: Math.floor(stat.mtimeMs / 1000),
              entryType: item.isDirectory() ? "directory" : "file",
              children: [],
            };
          });
        return { repositoryId: r.id, path, parentPath: path.split("/").slice(0, -1).join("/"), entries };
      }
      case "set_git_staging":
        return result(git(cwd, "--literal-pathspecs", args.staged ? "add" : "reset", "--", ...args.paths));
      case "get_git_index":
        return git(cwd, "write-tree");
      case "update_repository":
        if (controls.onUpdate) await controls.onUpdate(r);
        if (controls.delay) await new Promise((resolve) => setTimeout(resolve, controls.delay));
        return [result(r.vcsType === "svn" ? svn(cwd, "update") : git(cwd, "pull", "--ff-only"))];
      case "git_log":
        return git(cwd, "log", "-10", "--format=%h|%an|%ai|%s")
          .split("\n")
          .map((line) => {
            const [hash, author, date, message] = line.split("|");
            return { hash, author, date, message };
          });
      case "git_show_detail":
        return { hash: args.hash, files: [], diff: git(cwd, "show", "-1", "--stat", args.hash) };
      case "log_operation":
        logs.unshift({ ...args, id: logs.length + 1, createdAt: new Date().toISOString() });
        return logs.length;
      case "list_operation_logs":
        return logs;
      case "get_quality_scripts":
      case "get_commit_hooks":
        return [];
      case "commit_repository":
        throw Error("本地验收禁止实际提交");
      case "retry_push":
        throw Error("本地验收禁止推送");
      default:
        return null;
    }
  });
  await page.addInitScript((layout) => {
    if (!localStorage.getItem("gvmt-settings")) {
      localStorage.setItem("gvmt-settings", JSON.stringify({ layoutStyle: layout, autoRefresh: false }));
      localStorage.setItem("gvmt-layout-version", "2");
      localStorage.setItem("gvmt-custom-theme", "");
    }
    window.__TAURI_INTERNALS__ = { invoke: (cmd, args) => window.localVcs(cmd, args) };
  }, layout);
  return controls;
}
