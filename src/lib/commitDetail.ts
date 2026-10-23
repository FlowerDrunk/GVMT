import { gitShowDetail, svnShowDetail, type CommitDetail, type Repository } from "./api";

export async function fetchCommitDetail(repository: Repository, label: string): Promise<CommitDetail> {
  const revisionMatch = /^r(\d+)$/.exec(label);
  if (revisionMatch || repository.vcsType === "svn") {
    return svnShowDetail(
      repository.id,
      revisionMatch ? Number(revisionMatch[1]) : Number(label.replace(/^r/, "")),
    );
  }
  return gitShowDetail(repository.id, label);
}
