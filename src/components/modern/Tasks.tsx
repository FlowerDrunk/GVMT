import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  CircleMinus,
  Clock,
  Copy,
  ListChecks,
  LoaderCircle,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import {
  cancelOperation,
  listOperationLogs,
  logOperation,
  type OperationResult,
  type Repository,
} from "../../lib/api";
import { useWorkspace } from "../../lib/WorkspaceContext";

type Phase = "排队中" | "执行中" | "请求取消中" | "已取消" | "已完成" | "失败";
type Scope = Pick<Repository, "id" | "name" | "vcsType"> & { path?: string };
interface Task {
  id: number;
  repo: Scope;
  label: string;
  phase: Phase;
  step: string;
  lines: string[];
  time: string;
  cancelable: boolean;
}
type Job = {
  task: Task;
  execute: () => Promise<void>;
  resolve: (success: boolean) => void;
};
type Action = (step: (message: string) => void) => Promise<OperationResult | OperationResult[] | void>;
export type Tasks = ReturnType<typeof useTasks>;
const active = (task: Task) => ["排队中", "执行中", "请求取消中"].includes(task.phase);
const clock = () => new Date().toLocaleTimeString([], { hour12: false });

export function useTasks(repos: Repository[]) {
  const { showToast } = useWorkspace();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [expanded, setExpanded] = useState(false);
  const next = useRef(0);
  const running = useRef(new Map<number, Job>());
  const queue = useRef<Job[]>([]);
  const lookup = useRef(repos);
  lookup.current = repos;

  useEffect(() => {
    let disposed = false;
    if (repos.length)
      void listOperationLogs(undefined, 60, 0)
        .then((logs) => {
          if (disposed || !Array.isArray(logs)) return;
          setTasks((current) => [
            ...current.filter((task) => task.id > 0),
            ...logs.map(
              (log): Task => ({
                id: -log.id,
                repo: lookup.current.find((r) => r.id === log.repositoryId) ?? {
                  id: log.repositoryId ?? 0,
                  name: "仓库 " + (log.repositoryId ?? "—"),
                  vcsType: log.vcsType,
                },
                time: log.createdAt,
                label: log.operation,
                step: log.summary,
                lines: [...new Set([log.output, log.warning || ""].filter(Boolean))],
                phase: log.success ? "已完成" : "失败",
                cancelable: false,
              }),
            ),
          ]);
        })
        .catch(() => {});
    return () => {
      disposed = true;
    };
  }, [repos.length > 0]);

  const patch = useCallback((id: number, values: Partial<Task>, line?: string) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id !== id
          ? t
          : {
              ...t,
              ...values,
              lines: line ? [...t.lines.slice(-999), line] : t.lines,
            },
      ),
    );
  }, []);

  const drain = useCallback(function startJobs() {
    while (running.current.size < 3) {
      const index = queue.current.findIndex((j) => !running.current.has(j.task.repo.id));
      if (index === -1) return;
      const [job] = queue.current.splice(index, 1);
      const repoId = job.task.repo.id;
      running.current.set(repoId, job);
      void job.execute().finally(() => {
        running.current.delete(repoId);
        startJobs();
      });
    }
  }, []);

  const run = useCallback(
    (repo: Scope, label: string, action: Action, cancelable = false) => {
      const id = ++next.current;
      const task: Task = {
        id,
        repo,
        label,
        phase: "排队中",
        step: "等待执行",
        lines: [],
        time: clock(),
        cancelable,
      };
      setTasks((prev) => [task, ...prev]);
      return new Promise<boolean>((resolve) => {
        const execute = async () => {
          const step = (message: string) => patch(id, { step: message }, message);
          patch(id, { phase: "执行中", step: label });
          let stop: (() => void) | undefined;
          let ok = false;
          let summary = label;
          let output = "";
          try {
            const event = repo.id === -1 ? "clone-progress-line" : cancelable ? "svn-update-line-" + repo.id : "";
            if (event) stop = await listen<string>(event, (e) => step(e.payload)).catch(() => undefined);
            if (repo.id > 0) {
              const target = lookup.current.find((item) => item.id === repo.id);
              if (!target || target.path !== repo.path || target.vcsType !== repo.vcsType) {
                throw Error("仓库位置或类型已变化，任务没有执行");
              }
            }
            const result = await action(step);
            const results = Array.isArray(result) ? result : result ? [result] : [];
            ok = results.every((r) => r.success);
            output = results
              .flatMap((r) => [r.summary, r.output, r.warning])
              .filter(Boolean)
              .join("\n");
            summary = results.find((r) => !r.success)?.summary || results[results.length - 1]?.summary || label;
          } catch (error) {
            output = String(error);
            summary = output.split("\n")[0];
          } finally {
            try {
              stop?.();
            } catch {
              /* WebView is closing */
            }
          }
          patch(id, { phase: ok ? "已完成" : "失败", step: summary }, output);
          void logOperation({
            repositoryId: repo.id > 0 ? repo.id : null,
            operation: label,
            vcsType: repo.vcsType,
            success: ok,
            summary,
            output,
            warning: ok ? null : summary,
          }).catch(() => {});
          if (!ok) showToast(repo.name + " · " + label + "失败，详见任务中心", "error");
          resolve(ok);
        };
        queue.current.push({ task, execute, resolve });
        drain();
      });
    },
    [drain, patch, showToast],
  );

  async function cancel(task: Task) {
    const index = queue.current.findIndex((j) => j.task.id === task.id);
    if (index >= 0) {
      queue.current.splice(index, 1)[0].resolve(false);
      patch(task.id, { phase: "已取消", step: "未开始执行" });
    } else if (task.cancelable && running.current.get(task.repo.id)?.task.id === task.id) {
      patch(task.id, { phase: "请求取消中" }, "已请求取消，等待命令返回");
      try {
        await cancelOperation(task.repo.id);
      } catch (error) {
        // Never replace an outcome delivered while the cancellation request was pending.
        const message = "取消请求失败 · " + String(error);
        setTasks((current) =>
          current.map((t) =>
            t.id !== task.id
              ? t
              : {
                  ...t,
                  ...(t.phase === "请求取消中" ? { phase: "执行中" as const, step: message } : {}),
                  lines: [...t.lines, message],
                },
          ),
        );
      }
    }
  }
  const busy = (id: number) => tasks.some((task) => task.repo.id === id && active(task));
  return { tasks, expanded, setExpanded, busy, run, cancel };
}

const phaseIcons = {
  已完成: CheckCircle2,
  已取消: CircleMinus,
  请求取消中: LoaderCircle,
  失败: CircleAlert,
  排队中: Clock,
  执行中: LoaderCircle,
};

function TaskPhase({ phase }: { phase: Phase }) {
  const Icon = phaseIcons[phase];
  return (
    <span className="wb-phase" data-phase={phase}>
      <Icon className={Icon === LoaderCircle ? "wb-spin" : ""} />
      {phase}
    </span>
  );
}

function TaskTime({ time }: { time: string }) {
  if (!time) return <time>—</time>;
  return <time title={time}>{time.match(/\d{2}:\d{2}:\d{2}/)?.[0] ?? time}</time>;
}

function TaskEntry({ task, cancel }: { task: Task; cancel: Tasks["cancel"] }) {
  const { showToast } = useWorkspace();
  const [open, setOpen] = useState(false);
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (open) details.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const log = open ? task.lines.join("\n") || task.step : "";
  const repeated = [task.label, task.phase, task.phase.replace(/^已/, "")].includes(task.step);
  async function copy() {
    try {
      await navigator.clipboard.writeText(log);
      showToast("已复制任务日志", "success");
    } catch {
      showToast("无法访问剪贴板，请选中日志手动复制", "error");
    }
  }
  return (
    <div className="wb-task">
      <details ref={details} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary title={task.repo.name + " · " + task.label + " · " + task.step}>
          <ChevronRight className="wb-disclosure" />
          <TaskPhase phase={task.phase} />
          <strong className="wb-ellipsis">{task.repo.name}</strong>
          <span className="wb-ellipsis">{task.label}</span>
          <span className="wb-ellipsis wb-step">{repeated ? "" : task.step}</span>
          <TaskTime time={task.time} />
        </summary>
        {open && (
          <div className="wb-log">
            <div className="wb-log-toolbar">
              <Terminal />
              <strong>命令日志</strong>
              <button type="button" onClick={() => void copy()}>
                <Copy />
                复制日志
              </button>
            </div>
            <pre tabIndex={0} aria-label={task.repo.name + " 命令日志"}>
              {log}
            </pre>
          </div>
        )}
      </details>
      {(task.phase === "排队中" || (task.phase === "执行中" && task.cancelable)) && (
        <button
          type="button"
          className="wb-cancel-task"
          onClick={() => void cancel(task)}
          title={task.phase === "排队中" ? "移出队列" : "请求取消此仓库的操作，等待实际结果"}
        >
          <X size={14} />
          取消
        </button>
      )}
    </div>
  );
}

const filters = ["全部", "进行中", "失败", "已完成", "已取消"] as const;
type Filter = (typeof filters)[number];
const matches = (task: Task, filter: Filter) =>
  filter === "全部" || (filter === "进行中" ? active(task) : task.phase === filter);

export function TaskCenter({ center }: { center: Tasks }) {
  const { tasks, expanded, setExpanded, cancel } = center;
  const [filter, setFilter] = useState<Filter>("全部");
  const [query, setQuery] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const count = tasks.filter(active).length;
  const failed = tasks.filter((t) => t.phase === "失败").length;
  const last = tasks.find(active) ?? tasks[0];
  const term = query.trim().toLowerCase();
  const visible = expanded
    ? tasks.filter(
        (task) =>
          matches(task, filter) &&
          (!term ||
            [task.label, task.repo.name, task.step, ...task.lines].some((line) => line.toLowerCase().includes(term))),
      )
    : [];
  const reset = () => {
    setFilter("全部");
    setQuery("");
  };
  return (
    <footer
      className="wb-tasks"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !expanded || e.nativeEvent.isComposing) return;
        e.stopPropagation();
        e.preventDefault();
        if (query) setQuery("");
        else {
          setExpanded(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        className="wb-taskbar"
        aria-live="polite"
        aria-atomic="true"
        ref={trigger}
        aria-expanded={expanded}
        aria-controls={expanded ? "wb-tasklist" : undefined}
        title={expanded ? "收起任务中心，任务继续执行" : "展开任务中心，查看进度和命令日志"}
        onClick={() => setExpanded(!expanded)}
      >
        <strong>
          <ListChecks size={16} />
          任务中心
        </strong>
        <span className="wb-ellipsis" title={last?.step}>
          {last ? last.repo.name + " · " + last.label : "暂无任务"}
          {last && active(last) && last.step !== last.label && " · " + last.step}
        </span>
        {count > 0 && (
          <span className="wb-phase">
            <LoaderCircle size={14} className="wb-spin" />
            {count} 进行中
          </span>
        )}
        {failed > 0 && (
          <span className="wb-phase" data-phase="失败">
            <CircleAlert />
            {failed} 失败
          </span>
        )}
        {last && !count && last.phase !== "失败" && <TaskPhase phase={last.phase} />}
        {last && <TaskTime time={last.time} />}
        {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
      </button>
      {expanded && (
        <div className="wb-tasklist" id="wb-tasklist">
          <div className="wb-task-filter" role="group" aria-label="任务筛选">
            {filters.map((item) => (
              <button type="button" key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>
                {item} <span>{tasks.filter((task) => matches(task, item)).length}</span>
              </button>
            ))}
            <label className="wb-search">
              <Search />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选仓库、操作或日志"
                aria-label="筛选仓库、操作或日志"
              />
            </label>
          </div>
          {visible.map((task) => (
            <TaskEntry key={task.id} task={task} cancel={cancel} />
          ))}
          {!visible.length && (
            <div className="wb-no-tasks">
              {!tasks.length ? (
                "尚无任务记录"
              ) : (
                <>
                  没有匹配的任务{" "}
                  <button className="wb-link" type="button" onClick={reset}>
                    清除筛选
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </footer>
  );
}
