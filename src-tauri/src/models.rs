use crate::svn::error::{SvnAdvice, SvnError};
use serde::{Deserialize, Serialize};

// ── Repository / Detection ────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Repository {
    pub id: i64,
    pub name: String,
    pub path: String,
    pub vcs_type: String,
    pub remote_url: Option<String>,
    pub branch_or_revision: Option<String>,
    pub notes: String,
    pub tags: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub path_exists: bool,
}

impl Repository {
    pub fn with_path_check(mut self) -> Self {
        self.path_exists = std::path::Path::new(&self.path).exists();
        self
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedRepository {
    pub path: String,
    pub name: String,
    pub vcs_type: String,
    pub remote_url: Option<String>,
    pub branch_or_revision: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AddRepositoryInput {
    pub path: String,
    pub name: Option<String>,
}

// ── SVN Metadata ──────────────────────────────────────────────────────────

#[derive(Debug)]
pub struct SvnMetadata {
    pub remote_url: Option<String>,
    pub revision: Option<String>,
}

// ── Changes / Diff / Commit ───────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeItem {
    pub path: String,
    pub status: String,
    pub vcs_type: String,
    pub staged: bool,
    #[serde(default)]
    pub is_dir: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffRequest {
    pub path: String,
    pub vcs_type: String,
    pub status: String,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileRequest {
    pub path: String,
    pub vcs_type: String,
    pub status: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitRequest {
    pub message: String,
    pub push: bool,
    pub files: Vec<CommitFileRequest>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryDiff {
    pub repository_id: i64,
    pub path: String,
    pub vcs_type: String,
    pub status: String,
    pub content: String,
    pub is_binary: bool,
    pub warning: Option<String>,
}

// ── Status ────────────────────────────────────────────────────────────────

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryStatusSummary {
    pub total: usize,
    pub added: usize,
    pub modified: usize,
    pub deleted: usize,
    pub untracked: usize,
    pub conflicted: usize,
}

#[derive(Debug)]
pub struct RepositoryStatus {
    pub repository_id: i64,
    pub vcs_type: String,
    pub clean: bool,
    /// 该工作副本上已有其它 svn 操作持锁，本轮检测被跳过。
    /// 其余字段不代表当前状态，前端应保持上一次的结果不动。
    pub busy: bool,
    pub warning: Option<String>,
    pub missing_svn_cli: bool,
    pub summary: RepositoryStatusSummary,
    pub changes: Vec<ChangeItem>,
}

#[derive(Debug)]
pub struct OperationResult {
    pub operation: String,
    pub vcs_type: String,
    pub success: bool,
    pub summary: String,
    pub output: String,
    pub warning: Option<String>,
    pub missing_svn_cli: bool,
}

// `warning` 只承载原始诊断文本，下一步建议由 `advice` 承载（前端按机器码查 i18n）。
// `advice` 在序列化时按 SVN 错误分类算出而不是存成字段：OperationResult 的构造点分布在
// utils / git / ignore / startup / svn 多个模块，新增必填字段会同时破坏它们，
// 序列化期计算则保证任何构造点都不会漏掉建议。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OperationResultWire<'a> {
    operation: &'a str,
    vcs_type: &'a str,
    success: bool,
    summary: &'a str,
    output: &'a str,
    warning: &'a Option<String>,
    missing_svn_cli: bool,
    advice: Option<&'static str>,
}

impl Serialize for OperationResult {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        OperationResultWire {
            operation: &self.operation,
            vcs_type: &self.vcs_type,
            success: self.success,
            summary: &self.summary,
            output: &self.output,
            warning: &self.warning,
            missing_svn_cli: self.missing_svn_cli,
            advice: svn_advice(&self.vcs_type, self.missing_svn_cli, self.warning.as_deref()),
        }
        .serialize(serializer)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RepositoryStatusWire<'a> {
    repository_id: i64,
    vcs_type: &'a str,
    clean: bool,
    busy: bool,
    warning: &'a Option<String>,
    missing_svn_cli: bool,
    advice: Option<&'static str>,
    summary: &'a RepositoryStatusSummary,
    changes: &'a [ChangeItem],
}

impl Serialize for RepositoryStatus {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        RepositoryStatusWire {
            repository_id: self.repository_id,
            vcs_type: &self.vcs_type,
            clean: self.clean,
            busy: self.busy,
            warning: &self.warning,
            missing_svn_cli: self.missing_svn_cli,
            advice: svn_advice(&self.vcs_type, self.missing_svn_cli, self.warning.as_deref()),
            summary: &self.summary,
            changes: &self.changes,
        }
        .serialize(serializer)
    }
}

/// Git 的错误文本与 svn 分类无关，只对 svn / mixed 结果给建议。
fn svn_advice(
    vcs_type: &str,
    missing_svn_cli: bool,
    warning: Option<&str>,
) -> Option<&'static str> {
    // svn.exe 缺失在 spawn 阶段就失败，没有 `E` 错误码可分类，以该字段为准。
    if missing_svn_cli {
        return Some(advice_name(SvnAdvice::InstallCli));
    }
    if !matches!(vcs_type, "svn" | "mixed") {
        return None;
    }
    Some(advice_name(SvnError::classify(warning?).kind.advice()))
}

/// `SvnAdvice` 的稳定英文名，前端按它查文案，改动即破坏契约。
fn advice_name(advice: SvnAdvice) -> &'static str {
    match advice {
        SvnAdvice::InstallCli => "installCli",
        SvnAdvice::WaitForOtherOperation => "waitForOtherOperation",
        SvnAdvice::UpdateThenRetry => "updateThenRetry",
        SvnAdvice::ResolveConflict => "resolveConflict",
        SvnAdvice::RunUpgrade => "runUpgrade",
        SvnAdvice::ProvideCredentials => "provideCredentials",
        SvnAdvice::TrustCertificate => "trustCertificate",
        SvnAdvice::RetryLater => "retryLater",
    }
}

// ── Startup ───────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StartupContext {
    pub action: String,
    pub path: String,
}

// ── Windows Context Menu ──────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsContextMenuStatus {
    pub supported: bool,
    pub installed: bool,
    pub executable_path: Option<String>,
    pub warning: Option<String>,
}

// ── Commit Hooks ──────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitHook {
    pub id: i64,
    pub repository_id: i64,
    pub hook_type: String,       // "pre-commit" | "post-commit"
    pub enabled: bool,
    pub shell: String,           // "cmd" | "powershell"
    pub script: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitHookInput {
    pub hook_type: String,
    pub enabled: bool,
    pub shell: String,
    pub script: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCommitHooksRequest {
    pub repository_id: i64,
    pub hooks: Vec<CommitHookInput>,
}

// ── Quality Scripts ───────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityScript {
    pub id: i64,
    pub repository_id: i64,
    pub name: String,
    pub enabled: bool,
    pub shell: String,
    pub script: String,
    pub last_status: Option<String>,
    pub last_duration_ms: Option<i64>,
    pub last_output: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityScriptInput {
    pub repository_id: i64,
    pub name: String,
    pub enabled: bool,
    pub shell: String,
    pub script: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestHookResult {
    pub success: bool,
    pub output: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityScriptResult {
    pub script_id: i64,
    pub success: bool,
    pub output: String,
    pub duration_ms: i64,
}

// ── File Browser ──────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryFileEntry {
    pub name: String,
    pub path: String,
    pub entry_type: String,
    pub size: Option<u64>,
    pub modified_at: Option<u64>,
    pub children: Vec<RepositoryFileEntry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryDirectory {
    pub repository_id: i64,
    pub path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<RepositoryFileEntry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryFilePreview {
    pub repository_id: i64,
    pub path: String,
    pub name: String,
    pub size: u64,
    pub modified_at: Option<u64>,
    pub content: String,
    pub is_binary: bool,
    pub warning: Option<String>,
}

// ── Ignore Rules ──────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IgnoreRules {
    pub vcs_type: String,
    pub gitignore_path: Option<String>,
    pub gitignore_content: Option<String>,
    pub svnignore_content: Option<String>,
    pub svn_entries: Vec<SvnIgnoreEntry>,
    pub skip_worktree_files: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SvnIgnoreEntry {
    pub directory: String,
    pub rules: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGitignoreRequest {
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddIgnoreRuleRequest {
    pub path: String,
    pub vcs_type: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveIgnoreRuleRequest {
    pub path: String,
    pub vcs_type: String,
}

// ── Branches ──────────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchInfo {
    pub name: String,
    pub is_current: bool,
}

// ── Operation Log ──────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationLog {
    pub id: i64,
    pub repository_id: Option<i64>,
    pub operation: String,
    pub vcs_type: String,
    pub success: bool,
    pub summary: String,
    pub output: String,
    pub warning: Option<String>,
    pub created_at: String,
}

// ── Clone / Checkout Progress ──────────────────────────────────────────────

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CloneProgressStats {
    pub files: u32,
    pub size_mb: Option<f64>,
    pub speed_kbps: Option<f64>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn failed_svn(warning: Option<&str>) -> OperationResult {
        OperationResult {
            operation: "update".into(),
            vcs_type: "svn".into(),
            success: false,
            summary: "SVN 更新失败".into(),
            output: String::new(),
            warning: warning.map(str::to_string),
            missing_svn_cli: false,
        }
    }

    #[test]
    fn serializes_contract_keys_in_camel_case() {
        let json = serde_json::to_value(failed_svn(Some("svn: E155004: locked"))).unwrap();
        for key in [
            "operation",
            "vcsType",
            "success",
            "summary",
            "output",
            "warning",
            "missingSvnCli",
            "advice",
        ] {
            assert!(json.get(key).is_some(), "缺少字段 {key}");
        }
    }

    #[test]
    fn advice_comes_from_error_code_not_prose() {
        // 中文 locale 下散文不可用，错误码才是判据
        let json = serde_json::to_value(failed_svn(Some("svn: E155004: 请执行“svn cleanup”"))).unwrap();
        assert_eq!(json["advice"], "waitForOtherOperation");

        let json = serde_json::to_value(failed_svn(Some("svn: E155036: working copy too old"))).unwrap();
        assert_eq!(json["advice"], "runUpgrade");
    }

    #[test]
    fn missing_cli_wins_over_text_classification() {
        let mut result = failed_svn(Some("未找到 svn 命令行客户端"));
        result.missing_svn_cli = true;
        assert_eq!(serde_json::to_value(result).unwrap()["advice"], "installCli");
    }

    #[test]
    fn advice_is_null_without_warning_or_for_git() {
        assert!(serde_json::to_value(failed_svn(None)).unwrap()["advice"].is_null());

        let mut git_result = failed_svn(Some("fatal: not a git repository"));
        git_result.vcs_type = "git".into();
        assert!(serde_json::to_value(git_result).unwrap()["advice"].is_null());
    }
}
