import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkRemoteUpdates,
  getQualityScripts,
  getRepositoryStatus,
  type ChangeItem,
  type ChangeStatus,
  type Repository,
  type RepositoryStatus,
  type RemoteUpdateStatus,
} from "../../lib/api";
import { changeKey } from "../../lib/constants";
import type { useRepositories } from "../../hooks/useRepositories";
import { useWorkspace } from "../../lib/WorkspaceContext";

export type Repositories = ReturnType<typeof useRepositories>;
export type Page = "home" | "repo" | "history" | "quality" | "pr";
export type Target = "git" | "svn";
export type View = "changes" | "files" | "sync";
export type Snapshot = {
  status?: RepositoryStatus;
  remote?: RemoteUpdateStatus;
  error?: string;
  remoteError?: string;
  quality?: string;
  reading?: boolean;
  checkingRemote?: boolean;
  version?: number;
};

export type FileView = {
  tab: View;
  target: Target;
  query: string;
  filter: ChangeStatus | "";
  active?: string;
  index: number;
  checked: string[];
  scroll: number;
  collapsed: string[];
};

export function initialView(r: Repository): FileView {
  return {
    tab: "changes",
    target: r.vcsType === "svn" ? "svn" : "git",
    query: "",
    filter: "",
    index: 0,
    checked: [],
    scroll: 0,
    collapsed: [],
  };
}

export function project(r: Repository) {
  return r.tags?.split(",")[0].trim() || r.path.split(/[\\/]/).slice(-2)[0] || "未分组";
}

export const vcs = { git: "Git", svn: "SVN", mixed: "Git + SVN", unknown: "未知" };
export const fileKey = (f: ChangeItem) => changeKey(f) + (f.staged ? ":index" : ":work");
export const repositoryKey = (r: Repository) => JSON.stringify([r.id, r.path, r.vcsType]);
const snapshotKey = (r: Repository) => JSON.stringify([repositoryKey(r), r.remoteUrl, r.pathExists]);
export const draftKey = (r: Repository, target: Target) => "gvmt-draft:" + r.id + ":" + r.path + ":" + target;

export function fileRows(status?: RepositoryStatus) {
  return (status?.changes ?? []).flatMap((f) =>
    f.vcsType === "git" && f.staged && f.worktreeStatus
      ? [f, { ...f, staged: false, status: f.worktreeStatus }]
      : [f],
  );
}

export function problem(r: Repository, s?: Snapshot) {
  return !r.pathExists
    ? "仓库目录不存在"
    : r.vcsType === "unknown"
      ? "未知仓库类型"
      : s?.error || s?.status?.warning || (s?.status?.missingSvnCli ? "未安装 SVN 命令行工具" : "") || s?.remoteError;
}

export function unavailable(r: Repository, s?: Snapshot, target = r.vcsType) {
  if (!r.pathExists) return "仓库目录不存在";
  if (r.vcsType === "unknown") return "未知仓库类型";
  if (s?.error) return s.error;
  if (target !== "git" && s?.status?.missingSvnCli) return "未安装 SVN 命令行工具";
  if (target !== "git" && s?.status?.warning) return s.status.warning;
  if (!s?.status) return "正在读取仓库状态";
  return "";
}

export function useSnapshots(repos: Repository[]) {
  const { settings } = useWorkspace();
  const [cache, setCache] = useState<Record<string, Snapshot>>({});
  // A path edited in the repository manager may keep the same database id.
  const data: Record<number, Snapshot> = {};
  for (const repo of repos) data[repo.id] = cache[snapshotKey(repo)];
  const requests = useRef(new Map<string, number>());
  const pending = useRef(new Set<string>());
  const generation = useRef(0);
  const patch = useCallback((repository: Repository, next: Snapshot) => {
    const key = snapshotKey(repository);
    setCache((old) => ({ ...old, [key]: { ...old[key], ...next } }));
  }, []);

  // Local scans and network checks have independent lifetimes. A slow remote
  // cannot hold up the file list or replace a newer response.
  const scan = useCallback(
    async (r: Repository, remote = false, silent = false) => {
      if (!r.pathExists || (remote && !r.remoteUrl)) return;
      const key = snapshotKey(r) + (remote ? ":remote" : ":local");
      if (silent && pending.current.has(key)) return;
      const token = ++generation.current;
      const current = () => requests.current.get(key) === token;
      requests.current.set(key, token);
      pending.current.add(key);
      patch(r, remote ? { checkingRemote: true } : { reading: true });
      try {
        if (remote) {
          const value = await checkRemoteUpdates(r.id);
          if (current()) patch(r, { remote: value, remoteError: undefined });
        } else {
          const status = await getRepositoryStatus(r.id);
          if (!current() || status.repositoryId !== r.id || status.busy) return;
          patch(r, { status, error: undefined, version: token });
          const scripts = await getQualityScripts(r.id).catch(() => null);
          const enabled = scripts?.filter((s) => s.enabled);
          const quality = !enabled
            ? "检查不可用"
            : !enabled.length
              ? "未配置"
              : enabled.some((s) => s.lastStatus === "fail")
                ? "未通过"
                : enabled.every((s) => s.lastStatus === "pass")
                  ? "通过"
                  : "未运行";
          if (current()) patch(r, { quality });
        }
      } catch (error) {
        if (current())
          patch(r, remote ? { remote: undefined, remoteError: String(error) } : { error: String(error) });
      } finally {
        if (current()) {
          pending.current.delete(key);
          patch(r, remote ? { checkingRemote: false } : { reading: false });
        }
      }
    },
    [patch],
  );

  const refresh = useCallback(
    async (r: Repository) => {
      void scan(r, true);
      await scan(r);
    },
    [scan],
  );

  const scanAll = useCallback(
    (remote: boolean, silent: boolean) => {
      let index = 0,
        stopped = false;
      const worker = async () => {
        while (!stopped && index < repos.length) await scan(repos[index++], remote, silent);
      };
      for (let n = 0; n < 4; n++) void worker();
      return () => {
        stopped = true;
      };
    },
    [repos, scan],
  );

  useEffect(() => {
    const local = scanAll(false, true);
    const remote = scanAll(true, true);
    if (!settings.autoRefresh)
      return () => {
        local();
        remote();
      };
    const timer = window.setInterval(() => {
      if (!document.hidden) scanAll(false, true);
    }, settings.refreshIntervalMs);
    return () => {
      local();
      remote();
      clearInterval(timer);
    };
  }, [scanAll, settings.autoRefresh, settings.refreshIntervalMs]);

  return {
    data,
    refresh,
    scan,
    refreshAll: () => {
      scanAll(false, false);
      scanAll(true, false);
    },
  };
}
