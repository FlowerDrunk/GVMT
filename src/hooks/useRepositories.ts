import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  deleteRepository,
  getRepositoryRevision,
  listRepositories,
  type Repository,
} from "../lib/api";
import type { Translator } from "../lib/i18n";

interface UseRepositoriesOptions {
  setStatus: (value: string) => void;
  setIsLoading: (value: boolean) => void;
  t: Translator;
}

export function useRepositories({ setStatus, setIsLoading, t }: UseRepositoriesOptions) {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [path, setPath] = useState("");
  const [repositoryPendingDelete, setRepositoryPendingDelete] = useState<Repository | null>(null);
  const revisionRequestRef = useRef(new Map<number, number>());

  const selectedRepository = useMemo(
    () => repositories.find((repository) => repository.id === selectedId) ?? repositories[0],
    [repositories, selectedId],
  );

  const refreshLocalRevision = useCallback(async (id: number) => {
    const requestId = (revisionRequestRef.current.get(id) ?? 0) + 1;
    revisionRequestRef.current.set(id, requestId);
    try {
      const revision = await getRepositoryRevision(id);
      if (typeof revision !== "string" || !revision.trim() || revisionRequestRef.current.get(id) !== requestId) return;
      setRepositories((current) => current.some((repository) => repository.id === id && repository.branchOrRevision !== revision)
        ? current.map((repository) => repository.id === id ? { ...repository, branchOrRevision: revision } : repository)
        : current);
    } catch {
      // 读取失败时保留上一次已知版本。
    }
  }, []);

  useEffect(() => {
    if (selectedRepository?.vcsType !== "svn") return;
    void refreshLocalRevision(selectedRepository.id);
  }, [selectedRepository?.id, selectedRepository?.vcsType, refreshLocalRevision]);

  async function refreshRepositories() {
    setIsLoading(true);
    try {
      const nextRepositories = await listRepositories();
      setRepositories(nextRepositories);
      if (nextRepositories.length === 0) {
        setSelectedId(null);
      } else {
        setSelectedId(current => nextRepositories.some(r => r.id === current) ? current : nextRepositories[0].id);
      }
      setStatus(t("status.reposLoaded", { count: nextRepositories.length }));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void refreshRepositories();
  }, []);

  async function handleDeleteRepositoryRecord() {
    if (!repositoryPendingDelete) return;

    const wasSelected = selectedId === repositoryPendingDelete.id;
    setIsLoading(true);
    try {
      await deleteRepository(repositoryPendingDelete.id);
      setRepositoryPendingDelete(null);
      // Reload list but skip auto-select — don't trigger status scan on another large repo
      const nextRepositories = await listRepositories();
      setRepositories(nextRepositories);
      if (wasSelected) {
        setSelectedId(null);
      }
      setStatus(t("status.repoRecordDeleted"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setIsLoading(false);
    }
  }

  return {
    repositories,
    selectedId,
    setSelectedId,
    setBranch(id: number, branchOrRevision: string) {
      setRepositories(list => list.map(r => r.id === id ? {...r, branchOrRevision} : r));
    },
    path,
    setPath,
    selectedRepository,
    repositoryPendingDelete,
    setRepositoryPendingDelete,
    refreshRepositories,
    refreshLocalRevision,
    handleDeleteRepositoryRecord,
  };
}
