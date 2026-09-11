import { useCallback, useState } from "react";
import {
  listRepositoryFiles,
  readRepositoryFile,
  type Repository,
  type RepositoryDirectory,
  type RepositoryFileEntry,
  type RepositoryFilePreview,
} from "../lib/api";
import { replaceFileTreeChildren } from "../lib/utils";
import type { Translator } from "../lib/i18n";

interface UseFileTreeOptions {
  selectedRepository: Repository | undefined;
  setStatus: (value: string) => void;
  t: Translator;
}

export function useFileTree({ selectedRepository, setStatus, t }: UseFileTreeOptions) {
  const [repositoryFiles, setRepositoryFiles] = useState<RepositoryDirectory | null>(null);
  const [expandedFilePaths, setExpandedFilePaths] = useState<Set<string>>(new Set());
  const [isFileBrowserLoading, setIsFileBrowserLoading] = useState(false);
  const [selectedFilePreview, setSelectedFilePreview] = useState<RepositoryFilePreview | null>(null);
  const [isFilePreviewLoading, setIsFilePreviewLoading] = useState(false);
  const [isFilePreviewOpen, setIsFilePreviewOpen] = useState(false);

  const handleLoadRepositoryFiles = useCallback(async (relativePath = "") => {
    if (!selectedRepository) {
      setStatus(t("status.selectRepoFirst"));
      return;
    }

    setIsFileBrowserLoading(true);
    try {
      const nextFiles = await listRepositoryFiles(selectedRepository.id, relativePath);
      setRepositoryFiles(nextFiles);
      setSelectedFilePreview(null);
      setIsFilePreviewOpen(false);
      setExpandedFilePaths(new Set());
      setStatus(nextFiles.path ? t("status.openedPath", { path: nextFiles.path }) : t("status.openedRepoRoot"));
    } catch (error) {
      setRepositoryFiles(null);
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setIsFileBrowserLoading(false);
    }
  }, [selectedRepository, setStatus, t]);

  const toggleFileNode = useCallback((path: string) => {
    setExpandedFilePaths((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }, []);

  const handleExpandFileEntry = useCallback(async (entry: RepositoryFileEntry) => {
    if (!selectedRepository || entry.entryType !== "directory") return;

    if (expandedFilePaths.has(entry.path)) {
      toggleFileNode(entry.path);
      return;
    }

    // Always reload to get fresh data — lightweight for most repos
    setIsFileBrowserLoading(true);
    try {
      const nextDirectory = await listRepositoryFiles(selectedRepository.id, entry.path);
      setRepositoryFiles((current) =>
        current
          ? {
              ...current,
              entries: replaceFileTreeChildren(current.entries, entry.path, nextDirectory.entries),
            }
          : current,
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
      return;
    } finally {
      setIsFileBrowserLoading(false);
    }

    setExpandedFilePaths((current) => new Set(current).add(entry.path));
  }, [expandedFilePaths, selectedRepository, setStatus, t, toggleFileNode]);

  const handleSelectFileEntry = useCallback(async (entry: RepositoryFileEntry) => {
    if (!selectedRepository || entry.entryType !== "file") return;

    setSelectedFilePreview(null);
    setIsFilePreviewOpen(true);
    setIsFilePreviewLoading(true);
    try {
      const preview = await readRepositoryFile(selectedRepository.id, entry.path);
      setSelectedFilePreview(preview);
      setStatus(t("status.previewedFile", { path: entry.path }));
    } catch (error) {
      setSelectedFilePreview(null);
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setIsFilePreviewLoading(false);
    }
  }, [selectedRepository, setStatus, t]);

  const reset = useCallback(() => {
    setRepositoryFiles(null);
    setSelectedFilePreview(null);
    setIsFilePreviewOpen(false);
    setExpandedFilePaths(new Set());
    setIsFilePreviewLoading(false);
  }, []);

  const closeFilePreview = useCallback(() => {
    setIsFilePreviewOpen(false);
  }, []);

  return {
    repositoryFiles,
    expandedFilePaths,
    isFileBrowserLoading,
    selectedFilePreview,
    isFilePreviewLoading,
    isFilePreviewOpen,
    handleLoadRepositoryFiles,
    handleExpandFileEntry,
    handleSelectFileEntry,
    closeFilePreview,
    setExpandedFilePaths,
    reset,
  };
}
