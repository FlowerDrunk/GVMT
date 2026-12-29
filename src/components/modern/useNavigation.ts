import { useRef, useState } from "react";
import type { Repository } from "../../lib/api";
import {
  initialView,
  repositoryKey,
  type FileView,
  type Page,
  type Repositories,
  type Target,
  type View,
} from "./model";

type Route = { page: Page; repository?: string; target?: Target; tab?: View };
type RepoView = {
  target: Target;
  tab: View;
  files: Partial<Record<Target, FileView>>;
};

// Navigation stores locations, never snapshots of selection, drafts or VCS state.
// Going back must not roll a repository back to the state before a command ran.
export function useNavigation(repo: Repositories) {
  const [page, setPage] = useState<Page>("home");
  const [views, setViews] = useState<Record<string, RepoView>>({});
  const back = useRef<Route[]>([]);
  const forward = useRef<Route[]>([]);
  const current = repo.selectedRepository;

  function read(r: Repository) {
    const saved = views[repositoryKey(r)];
    const target = r.vcsType === "mixed" ? saved?.target || "git" : initialView(r).target;
    return { ...(saved?.files[target] || initialView(r)), target, tab: saved?.tab ?? "changes" };
  }
  const view = current && read(current);
  const here: Route = { page, repository: current && repositoryKey(current), tab: view?.tab, target: view?.target };

  function patch(next: Partial<FileView>, r = current) {
    if (!r) return;
    setViews((old) => {
      const prev = old[repositoryKey(r)];
      const target = next.target ?? prev?.target ?? initialView(r).target;
      const tab = next.tab ?? prev?.tab ?? "changes";
      const fileView = { ...(prev?.files[target] || initialView(r)), ...next, target, tab };
      return { ...old, [repositoryKey(r)]: { target, tab, files: { ...prev?.files, [target]: fileView } } };
    });
  }

  function go(next: Page, r = current, changes: Partial<FileView> = {}) {
    const destination = r && read(r);
    if (
      next !== page ||
      r?.id !== current?.id ||
      (changes.tab && changes.tab !== destination?.tab) ||
      (changes.target && changes.target !== destination?.target)
    ) {
      back.current = [...back.current.slice(-49), here];
      forward.current = [];
    }
    if (r) {
      repo.setSelectedId(r.id);
      if (Object.keys(changes).length) patch(changes, r);
    }
    setPage(next);
  }

  function travel(reverse: boolean) {
    const from = reverse ? back : forward;
    const to = reverse ? forward : back;
    while (from.current.length) {
      const route = from.current.pop()!;
      const r = repo.repositories.find((item) => repositoryKey(item) === route.repository);
      if (!r && route.page !== "home") continue;
      to.current.push(here);
      if (r && route.page !== "home") {
        repo.setSelectedId(r.id);
        patch({ tab: route.tab, target: route.target }, r);
      }
      setPage(route.page);
      return;
    }
  }
  return { page, go, view, patch, travel, canBack: back.current.length > 0, canForward: forward.current.length > 0 };
}
