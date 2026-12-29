import { FormEvent, useEffect, useMemo, useState } from "react";
import type { Repository } from "../../lib/api";
import { addRepository, detectRepository, isTauriRuntime, openInExplorer, pickFolder, updateRepositoryInfo, updateRepositoryTags } from "../../lib/api";
import { statusTone } from "../../lib/utils";
import { getVcsLabels } from "../../lib/constants";
import type { Translator } from "../../lib/i18n";
import { ContextMenu, ContextMenuItem } from "../shared/ContextMenu";
import { Button } from "../ui/button";
import { Modal, ModalHeading } from "../shared/Modal";

export interface ExplorerActions {
  add: () => void;
  edit: (repository: Repository) => void;
  tags: (repository: Repository) => void;
}

interface ExplorerPaneProps {
  renderTree?: (actions: ExplorerActions) => React.ReactNode;
  path: string;
  onPathChange: (path: string) => void;
  isLoading: boolean;
  repositories: Repository[];
  selectedRepository: Repository | undefined;
  onSelectRepository: (id: number) => void;
  onRepositoriesChanged: () => void;
  onDeleteRepository: (repository: Repository) => void;
  onRefreshRepositories: () => void;
  onDropPath: (path: string) => void;
  onCollapse: () => void;
  onSetStatus: (msg: string) => void;
  onCloneRepository: (url: string, path: string, shallow: boolean, ignoreExternals: boolean) => Promise<boolean>;
  isCloningActive?: boolean;
  latestSvnRevisions?: Record<number, string>;
  changeCount?: number;
  remoteBehind?: boolean;
  conflictCount?: number;
  t: Translator;
}

export function ExplorerPane({
  renderTree,
  path,
  onPathChange,
  isLoading,
  repositories,
  selectedRepository,
  onSelectRepository,
  onRepositoriesChanged,
  onDeleteRepository,
  onRefreshRepositories,
  onDropPath,
  onCollapse,
  onSetStatus,
  onCloneRepository,
  isCloningActive,
  latestSvnRevisions = {},
  changeCount = 0,
  remoteBehind = false,
  conflictCount = 0,
  t,
}: ExplorerPaneProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isPickingFolder, setIsPickingFolder] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<"local" | "remote">("local");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [isCloning, setIsCloning] = useState(false);
  const [shallowClone, setShallowClone] = useState(true);
  const [ignoreExternals, setIgnoreExternals] = useState(true);

  const [editRepo, setEditRepo] = useState<Repository | null>(null);
  const [editName, setEditName] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [tagDialogRepo, setTagDialogRepo] = useState<Repository | null>(null);
  const [tagDialogTags, setTagDialogTags] = useState<string[]>([]);
  const [tagDialogInput, setTagDialogInput] = useState("");
  const [editPath, setEditPath] = useState("");
  const [editRemoteUrl, setEditRemoteUrl] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  async function handleSaveEdit() {
    if (!editRepo) return;
    setIsSavingEdit(true);
    try {
      await updateRepositoryInfo(editRepo.id, {
        name: editName.trim() || undefined,
        notes: editNotes.trim() || undefined,
        path: editPath.trim() !== editRepo.path ? editPath.trim() : undefined,
        remoteUrl: editRemoteUrl.trim() !== (editRepo.remoteUrl ?? "") ? (editRemoteUrl.trim() || undefined) : undefined,
      });
      setEditRepo(null);
      onRepositoriesChanged();
    } catch (error) {
      setAddError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSavingEdit(false);
    }
  }

  function openEditDialog(repo: Repository) {
    setEditRepo(repo);
    setEditName(repo.name);
    setEditNotes(repo.notes || "");
    setEditPath(repo.path);
    setEditRemoteUrl(repo.remoteUrl ?? "");
    setAddError(null);
  }

  function openTagDialog(repo: Repository) {
    setTagDialogRepo(repo);
    setTagDialogTags(parseTags(repo.tags || ""));
    setTagDialogInput("");
  }

  function addTagToDialog() {
    const name = tagDialogInput.trim();
    if (!name || tagDialogTags.includes(name)) { setTagDialogInput(""); return; }
    setTagDialogTags((prev) => [...prev, name]);
    setTagDialogInput("");
  }

  function removeTagFromDialog(name: string) {
    setTagDialogTags((prev) => prev.filter((t) => t !== name));
  }

  function handleTagInputKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") { e.preventDefault(); addTagToDialog(); }
    if (e.key === "," || e.key === "，") {
      e.preventDefault();
      if (tagDialogInput.trim()) addTagToDialog();
    }
  }

  async function saveTagDialog() {
    if (!tagDialogRepo) return;
    try {
      await updateRepositoryTags(tagDialogRepo.id, tagDialogTags.join(", "));
      onRepositoriesChanged();
    } catch { /* ignore */ }
    setTagDialogRepo(null);
  }

  const TAG_COLORS = ["#6366f1","#0891b2","#059669","#d97706","#dc2626","#7c3aed","#db2777","#2563eb","#0d9488","#ca8a04","#9333ea","#e11d48"];

  function tagColor(name: string): string {
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
    return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
  }

  const VCS_ACCENT: Record<string, string> = { git: "#f05133", svn: "#2b7cd3", mixed: "#8b5cf6", unknown: "#94a3b8" };

  function parseTags(tags: string): string[] {
    return tags.split(",").map((t) => t.trim()).filter(Boolean);
  }

  const isSvnUrl = useMemo(() => {
    const lower = remoteUrl.trim().toLowerCase();
    if (!lower) return false;
    return lower.startsWith("svn://") || lower.startsWith("svn+ssh://")
      || lower.includes("/svn/") || lower.includes("/trunk")
      || lower.includes("/branches") || lower.includes("/tags");
  }, [remoteUrl]);

  useEffect(() => {
    if (!isCloningActive) {
      setIsCloning(false);
    }
  }, [isCloningActive]);

  const filteredRepos = useMemo(() => {
    let list = repositories;
    if (searchQuery.trim()) {
      const lower = searchQuery.toLowerCase();
      list = list.filter(
        (r) =>
          r.name.toLowerCase().includes(lower) ||
          r.path.toLowerCase().includes(lower) ||
          (r.tags || "").toLowerCase().includes(lower),
      );
    }
    return [...list].sort((a, b) => {
      if (a.pathExists !== b.pathExists) return a.pathExists ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [repositories, searchQuery]);

  function closeAddDialog() {
    if (isCloning) return;
    setIsAddDialogOpen(false);
    setAddError(null);
    onPathChange("");
    setRemoteUrl("");
    setAddMode("local");
    setIsPickingFolder(false);
  }

  async function handlePickFolder() {
    setIsPickingFolder(true);
    try {
      const folderPath = await pickFolder();
      if (folderPath) {
        onPathChange(folderPath);
      }
    } catch {
      // User cancelled
    } finally {
      setIsPickingFolder(false);
    }
  }

  async function handleAddRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (addMode === "remote") {
      const trimmedUrl = remoteUrl.trim();
      const trimmedPath = path.trim();
      if (!trimmedUrl) { setAddError(t("explorer.enterRemoteUrl")); return; }
      if (!trimmedPath) { setAddError(t("explorer.selectLocalDir")); return; }

      setIsCloning(true);
      setAddError(null);
      // Clone runs in the background. Close the add dialog immediately so the
      // progress dialog is visible and the rest of the app stays usable.
      setIsAddDialogOpen(false);
      try {
        const ok = await onCloneRepository(trimmedUrl, trimmedPath, shallowClone, ignoreExternals);
        if (ok) {
          onPathChange("");
          setRemoteUrl("");
          setAddMode("local");
          setAddError(null);
          onRepositoriesChanged();
        }
      } catch (error) {
        setAddError(error instanceof Error ? error.message : String(error));
        setIsAddDialogOpen(true);
      } finally {
        setIsCloning(false);
      }
      return;
    }

    const trimmedPath = path.trim();
    if (!trimmedPath) {
      setAddError(t("explorer.pleaseSelectRepoDir"));
      return;
    }

    setIsAdding(true);
    setAddError(null);
    try {
      const detected = await detectRepository(trimmedPath);
      if (detected.vcsType === "unknown") {
        setAddError(t("explorer.noRepoDetected"));
        return;
      }
      await addRepository({ path: trimmedPath });
      onPathChange("");
      setRemoteUrl("");
      setAddMode("local");
      setIsAddDialogOpen(false);
      setAddError(null);
      onRepositoriesChanged();
      onSetStatus(t("status.repoAdded", { name: detected.name }));
    } catch (error) {
      setAddError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsAdding(false);
    }
  }

  function handleDragOver(event: React.DragEvent) {
    event.preventDefault();
    setIsDragOver(true);
  }

  function handleDragLeave() {
    setIsDragOver(false);
  }

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    setIsDragOver(false);
    const file = event.dataTransfer.files[0] as (File & { path?: string }) | undefined;
    if (file?.path) {
      onDropPath(file.path);
      setIsAddDialogOpen(true);
      setAddError(null);
    }
  }

  const Container = renderTree ? "div" : "aside";
  return (
    <Container
      className={renderTree ? "wb-host" : `explorer-pane${isDragOver ? " drag-over" : ""}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {renderTree ? renderTree({
        add: () => { setAddError(null); setIsAddDialogOpen(true); },
        edit: openEditDialog, tags: openTagDialog,
      }) : <>
      <header className="pane-header">
        <div>
          <h1>{t("explorer.repoList")}</h1>
        </div>
        <div className="pane-header-actions">
          <button
            type="button"
            className="pane-icon-btn pane-add-btn"
            title={t("explorer.addRepoBtn")}
            aria-label={t("explorer.addRepoBtn")}
            aria-haspopup="dialog"
            onClick={() => { setAddError(null); setIsAddDialogOpen(true); }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
              <line x1="12" y1="11" x2="12" y2="17" />
              <line x1="9" y1="14" x2="15" y2="14" />
            </svg>
          </button>
          <button
            type="button"
            className="pane-icon-btn"
            title={t("activity.closeRepositories")}
            aria-label={t("activity.closeRepositories")}
            onClick={onCollapse}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
        </div>
      </header>

      <section className="repo-section">
        <div className="repo-section-header">
          <div className="section-title">
            <span>{t("explorer.repoList")}</span>
            <span className="repo-list-count">{filteredRepos.length}</span>
          </div>

          {repositories.length > 3 ? (
            <div className="repo-search">
              <input
                className="repo-search-input"
                placeholder={t("explorer.searchRepo")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          ) : null}
        </div>

        <div className="repo-list">
          {filteredRepos.length === 0 ? (
            <div className="empty-list">
              <svg className="empty-icon" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
              <span>{searchQuery ? t("explorer.noMatch") : t("explorer.dropHint")}</span>
            </div>
          ) : (
            filteredRepos.map((repository) => {
              const isSelected = selectedRepository?.id === repository.id;
              const rowChanges = isSelected ? changeCount : 0;
              const rowBehind = isSelected && remoteBehind;
              const rowConflicts = isSelected ? conflictCount : 0;
              const statusKind = !repository.pathExists
                ? "danger"
                : rowConflicts > 0
                  ? "danger"
                  : rowBehind || rowChanges > 0
                    ? "warn"
                    : isSelected
                      ? "ok"
                      : "neutral";
              return (
              <ContextMenu
                key={repository.id}
                trigger={
                  <div className="repo-row-wrap">
                    <button
                      className={`repo-item ${!repository.pathExists ? "repo-missing" : ""} ${isSelected ? "active" : ""}`}
                      style={{ "--repo-accent": VCS_ACCENT[repository.vcsType] ?? "var(--line)" } as React.CSSProperties}
                      type="button"
                      aria-current={isSelected ? "true" : undefined}
                      onClick={() => onSelectRepository(repository.id)}
                    >
                      <span className={`repo-dot ${repository.pathExists ? statusTone(repository.vcsType) : "danger"}`} />
                      <span className="repo-body">
                        <span className="repo-header">
                          <strong>{repository.name}</strong>
                          {!repository.pathExists ? <span className="repo-missing-tag">已删除</span> : null}
                        </span>
                        <span className="repo-meta">
                          <span className={`repo-vcs ${repository.vcsType}`}>{getVcsLabels(t)[repository.vcsType]}</span>
                          {(latestSvnRevisions[repository.id] ?? repository.branchOrRevision) ? (
                            <>
                              <span className="repo-meta-sep">·</span>
                              <span className="repo-branch">{latestSvnRevisions[repository.id] ?? repository.branchOrRevision}</span>
                            </>
                          ) : null}
                          {repository.tags ? (
                            <>
                              <span className="repo-meta-sep">·</span>
                              <span className="repo-tags-row">
                                {parseTags(repository.tags).map((tag) => (
                                  <span key={tag} className="repo-tag-chip" style={{ background: tagColor(tag) }}>{tag}</span>
                                ))}
                              </span>
                            </>
                          ) : null}
                        </span>
                      </span>
                      <span className="repo-side">
                        {rowChanges > 0 ? <span className="repo-count-chip">{rowChanges}</span> : null}
                        <span className={`repo-status-pip ${statusKind}`} />
                      </span>
                    </button>
                  </div>
                }
              >
                <ContextMenuItem onSelect={() => openEditDialog(repository)}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="ctx-menu-icon"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  {t("explorer.editInfo")}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => openTagDialog(repository)}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="ctx-menu-icon"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/></svg>
                  {repository.tags ? "编辑标签" : "添加标签"}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => { openInExplorer(repository.path); }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="ctx-menu-icon"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
                  {t("explorer.openDir")}
                </ContextMenuItem>
                <div className="ctx-menu-sep" />
                <ContextMenuItem
                  className="danger"
                  onSelect={() => onDeleteRepository(repository)}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="ctx-menu-icon"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  {t("explorer.deleteRecordContext")}
                </ContextMenuItem>
              </ContextMenu>
              );
            })
          )}
        </div>

      </section>
      </>}

      <Modal
        open={isAddDialogOpen}
        onClose={closeAddDialog}
        labelledBy="add-repo-title"
        className="add-repo-modal"
        preventBackdropClose={isCloning}
      >
        <ModalHeading
          eyebrow={t("explorer.repoList")}
          title={t("explorer.addRepoBtn")}
          titleId="add-repo-title"
          onClose={closeAddDialog}
          t={t}
        />
        <form className="add-repo-form" onSubmit={handleAddRepository}>
          <div className="add-mode-toggle">
            <button type="button" className={`add-mode-btn ${addMode === "local" ? "active" : ""}`} onClick={() => { setAddMode("local"); setAddError(null); }}>{t("explorer.openRepo")}</button>
            <button type="button" className={`add-mode-btn ${addMode === "remote" ? "active" : ""}`} onClick={() => { setAddMode("remote"); setAddError(null); }}>{t("explorer.cloneRepo")}</button>
          </div>

          {addMode === "remote" ? (
            <>
              <label>{t("explorer.remoteUrl")}</label>
              <input
                type="text"
                placeholder={t("explorer.remoteUrlPlaceholder")}
                value={remoteUrl}
                onChange={(e) => setRemoteUrl(e.target.value)}
              />
              {remoteUrl.trim() ? (
                <div className="clone-options">
                  <span className="clone-options-label">{isSvnUrl ? t("explorer.svnOptions") : t("explorer.gitOptions")}</span>
                  {!isSvnUrl ? (
                    <label className="shallow-clone-label">
                      <input type="checkbox" checked={shallowClone} onChange={(e) => setShallowClone(e.target.checked)} />
                      {t("explorer.shallowCloneDesc")}
                    </label>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}

          <label>{t("explorer.localDirectory")}</label>
          <div className="path-picker-row">
            <input
              className="path-input"
              type="text"
              placeholder={t("explorer.localDirPlaceholder")}
              value={path}
              onChange={(e) => onPathChange(e.target.value)}
              onBlur={async () => {
                const trimmed = path.trim();
                if (!trimmed) return;
                if (isTauriRuntime()) {
                  try {
                    const { invoke } = await import("@tauri-apps/api/core");
                    await invoke("ensure_directory", { path: trimmed });
                  } catch (error) {
                    const msg = error instanceof Error ? error.message : String(error);
                    if (!msg.includes("already exists") && !msg.includes("已存在")) {
                      setAddError(t("explorer.dirCreateFailed", { msg }));
                    }
                  }
                }
              }}
            />
            <button
              type="button"
              className="path-picker-icon"
              onClick={handlePickFolder}
              disabled={isPickingFolder || isCloning}
              title={t("explorer.selectFolder")}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
              </svg>
            </button>
          </div>
          {addError ? <p className="add-repo-error">{addError}</p> : null}
          {isCloning ? <p className="clone-progress-hint">{t("explorer.cloningInProgress")}</p> : null}
          <div className="form-actions">
            <Button variant="secondary" onClick={closeAddDialog} type="button">
              {t("ui.cancel")}
            </Button>
            <Button variant="default" type="submit" disabled={isAdding || isCloning || !path || !isTauriRuntime() || (addMode === "remote" && !remoteUrl.trim())}>
              {isCloning ? t("explorer.cloning") : isAdding ? t("explorer.adding") : addMode === "remote" ? t("explorer.cloneRepoBtn") : t("explorer.addRepoBtn")}
            </Button>
          </div>
          {!isTauriRuntime() ? <p className="inline-warning">{t("explorer.tauriWarning")}</p> : null}
        </form>
      </Modal>

      {editRepo ? (
        <Modal open={true} onClose={() => setEditRepo(null)} labelledBy="edit-repo-title" className="edit-repo-modal">
          <ModalHeading eyebrow={t("explorer.editRepo")} title={editRepo.name} titleId="edit-repo-title" onClose={() => setEditRepo(null)} t={t} />
          <div className="edit-repo-body">
            <label>{t("explorer.repoName")}</label>
            <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} />
            <label>{t("explorer.localDirectory")}</label>
            <input type="text" value={editPath} onChange={(e) => setEditPath(e.target.value)} placeholder={editRepo?.path} />
            <label>{t("explorer.remoteUrl")}</label>
            <input type="text" value={editRemoteUrl} onChange={(e) => setEditRemoteUrl(e.target.value)} placeholder={t("explorer.remoteUrlPlaceholder")} />
            <label>{t("explorer.notes")}</label>
            <textarea rows={3} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} placeholder={t("explorer.notesPlaceholder")} />
            {addError ? <p className="add-repo-error">{addError}</p> : null}
            <div className="form-actions">
              <Button variant="secondary" onClick={() => setEditRepo(null)} type="button">{t("ui.cancel")}</Button>
              <Button variant="default" onClick={handleSaveEdit} disabled={isSavingEdit || !editName.trim()}>
                {isSavingEdit ? t("ui.saving") : t("ui.save")}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {tagDialogRepo ? (
        <Modal open={true} onClose={() => setTagDialogRepo(null)} labelledBy="tag-dialog-title" className="tag-dialog">
          <ModalHeading eyebrow="标签" title={tagDialogRepo.name} titleId="tag-dialog-title" onClose={() => setTagDialogRepo(null)} t={t} />
          <div className="tag-dialog-body">
            <div className="tag-preview-row">
              {tagDialogTags.length === 0 ? (
                <span className="tag-preview-empty">点击下方输入框添加标签</span>
              ) : (
                tagDialogTags.map((tag) => (
                  <span key={tag} className="tag-preview-chip" style={{ background: tagColor(tag) }}>
                    {tag}
                    <button className="tag-chip-remove" onClick={() => removeTagFromDialog(tag)} type="button" title="移除">
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                    </button>
                  </span>
                ))
              )}
            </div>
            <div className="tag-input-row">
              <input
                className="tag-dialog-input"
                value={tagDialogInput}
                onChange={(e) => setTagDialogInput(e.target.value)}
                onKeyDown={handleTagInputKeyDown}
                placeholder="输入标签名，回车添加"
                autoFocus
              />
              <Button variant="ghost" size="sm" onClick={addTagToDialog} disabled={!tagDialogInput.trim()} type="button">添加</Button>
            </div>
            <div className="form-actions">
              <Button variant="secondary" onClick={() => setTagDialogRepo(null)} type="button">{t("ui.cancel")}</Button>
              <Button variant="default" onClick={saveTagDialog} type="button">{t("ui.save")}</Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </Container>
  );
}
