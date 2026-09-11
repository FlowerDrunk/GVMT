import { useCallback, useEffect, useRef, useState } from "react";
import {
  getRepositoryStatus,
  isTauriRuntime,
  openSvnCliDownloadPage,
  updateRepository,
  type ChangeItem,
  type OperationResult,
  type Repository,
  type RepositoryStatus,
} from "../lib/api";
import type { Translator } from "../lib/i18n";

interface UseRepositoryStatusOptions {
  selectedRepository: Repository | undefined;
  autoRefresh: boolean;
  refreshIntervalMs: number;
  setStatus: (value: string) => void;
  setIsLoading: (value: boolean) => void;
  t: Translator;
  onOperationFailure?: (results: OperationResult[]) => void;
}

export function useRepositoryStatus({
  selectedRepository,
  autoRefresh,
  refreshIntervalMs,
  setStatus,
  setIsLoading,
  t,
  onOperationFailure,
}: UseRepositoryStatusOptions) {
  const abortRef = useRef(false);
  const inFlightRef = useRef(false);
  const syncKeysRef = useRef<(changes: ChangeItem[]) => void>(() => {});
  const [repositoryStatus, setRepositoryStatus] = useState<RepositoryStatus | null>(null);
  const [operationResults, setOperationResults] = useState<OperationResult[]>([]);

  const loadRepositoryStatus = useCallback(
    async (silent = false) => {
      if (!selectedRepository) {
        if (!silent) setStatus(t("status.selectRepoFirst"));
        return;
      }

      // 单飞：只约束静默轮询。上一次还没回来就不要再发 ——
      // 大工作副本上一次全量 status 可能超过刷新间隔，放任叠加会让
      // 请求互相超车、后到的旧响应覆盖新响应。
      if (silent && inFlightRef.current) return;
      if (silent) inFlightRef.current = true;

      if (!silent) setIsLoading(true);
      try {
        const nextStatus = await getRepositoryStatus(selectedRepository.id);
        if (abortRef.current) return;
        // 后端在已有 svn 操作持锁时会跳过本轮检测并回 busy，
        // 此时保留上一次结果，避免变更列表被空数据抹掉。
        if (nextStatus.busy) return;
        setRepositoryStatus(nextStatus);
        syncKeysRef.current(nextStatus.changes);
        if (!silent) setStatus(nextStatus.clean ? t("status.clean") : t("status.changesDetected", { count: nextStatus.summary.total }));
      } catch (error) {
        if (abortRef.current) return;
        // 失败时保留上一次结果。状态检测失败（工作副本被占用、svn.exe 缺失、
        // 网络中断）不等于变更消失；旧实现直接置 null，会让变更列表凭空清空，
        // 而静默轮询下连原因都不显示。
        if (!silent) setStatus(error instanceof Error ? error.message : String(error));
      } finally {
        if (silent) inFlightRef.current = false;
        if (!silent) setIsLoading(false);
      }
    },
    [selectedRepository, setStatus, setIsLoading],
  );

  async function handleLoadRepositoryStatus() {
    if (!selectedRepository) {
      setStatus(t("status.selectRepoFirst"));
      return;
    }

    await loadRepositoryStatus(false);
  }

  async function handleOpenSvnDownload(target: "tortoise" | "sliksvn") {
    try {
      await openSvnCliDownloadPage(target);
      setStatus(target === "sliksvn" ? t("status.openedSlikSvn") : t("status.openedTortoise"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleUpdateRepository(depth?: string) {
    if (!selectedRepository) {
      setStatus(t("status.selectRepoFirst"));
      return;
    }

    setIsLoading(true);
    try {
      const results = await updateRepository(selectedRepository.id, depth);
      setOperationResults(results);
      const failed = results.filter((result) => !result.success);
      setStatus(failed.length === 0 ? t("status.updateComplete") : t("status.updateStepsFailed", { count: failed.length }));
      if (failed.length > 0) onOperationFailure?.(failed);
      await handleLoadRepositoryStatus();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // 异常没有 OperationResult，构造一条让操作面板与详情弹窗也能看到原因
      const failure: OperationResult = {
        operation: "update",
        vcsType: selectedRepository.vcsType,
        success: false,
        summary: message,
        output: message,
        warning: message,
        missingSvnCli: false,
      };
      setOperationResults([failure]);
      onOperationFailure?.([failure]);
      setStatus(message);
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    if (!selectedRepository || !isTauriRuntime()) {
      return;
    }

    abortRef.current = false;
    let isCancelled = false;

    void loadRepositoryStatus(true).then(() => {
      if (isCancelled) return;
    });

    if (!autoRefresh) {
      return () => {
        isCancelled = true;
        abortRef.current = true;
      };
    }

    const refreshTimer = window.setInterval(() => {
      // 窗口不可见时不轮询：大工作副本一次全量 status 要数秒，
      // 在后台跑只是白占着工作副本锁。
      if (document.hidden) return;
      void loadRepositoryStatus(true);
    }, refreshIntervalMs);

    return () => {
      isCancelled = true;
      abortRef.current = true;
      window.clearInterval(refreshTimer);
    };
  }, [selectedRepository?.id, loadRepositoryStatus, autoRefresh, refreshIntervalMs]);

  function reset() {
    setRepositoryStatus(null);
    setOperationResults([]);
  }

  return {
    repositoryStatus,
    setRepositoryStatus,
    operationResults,
    setOperationResults,
    syncKeysRef,
    loadRepositoryStatus,
    handleLoadRepositoryStatus,
    handleOpenSvnDownload,
    handleUpdateRepository,
    reset,
  };
}
