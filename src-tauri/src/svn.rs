pub mod cli;
pub mod error;
pub mod lock;
pub mod status;

use crate::command_exec::os_str_to_string;
use tauri::Emitter;
use crate::file_browser::normalize_relative_path;
use crate::models::{BranchInfo, ChangeItem, CloneProgressStats, CommitFileRequest, OperationResult, SvnMetadata};
use crate::utils::{failed_operation, success_operation};
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex, OnceLock,
};
use std::time::{Duration, Instant, SystemTime};

static SVNIGNORE_CACHE: OnceLock<Mutex<HashMap<String, (Option<SystemTime>, Arc<Vec<IgnorePattern>>)>>> =
    OnceLock::new();

pub fn svn_info(path: &str) -> Result<String, String> {
    run_svn_text(&svn_args(&["info", path]), cli::TIMEOUT_READ)
}

pub fn detect_svn_metadata(
    path: &str,
    repository_path: &Path,
) -> Result<SvnMetadata, String> {
    detect_svn_metadata_from_wc_db(repository_path).or_else(|_| {
        let info = svn_info(path)?;
        Ok(SvnMetadata {
            remote_url: parse_svn_info_item(&info, "URL"),
            revision: parse_svn_info_item(&info, "Revision"),
        })
    })
}

pub fn parse_svn_info_item(info: &str, label: &str) -> Option<String> {
    let prefix = format!("{label}:");
    info.lines().find_map(|line| {
        line.strip_prefix(&prefix)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned)
    })
}

pub fn svn_status_changes(path: &str) -> Result<Vec<ChangeItem>, String> {
    let entries = match status::fetch_status_entries(path) {
        Ok(entries) => entries,
        Err(error) if error.is_locked() => {
            // 锁冲突时清理一次再试。绝不重建工作副本 —— 成因是并发，不是元数据损坏。
            let _ = cli::run_svn(&svn_args(&["cleanup", path]), cli::TIMEOUT_READ);
            status::fetch_status_entries(path).map_err(String::from)?
        }
        Err(error) => return Err(error.into()),
    };

    let patterns = load_svnignore_patterns(path);
    Ok(entries
        .into_iter()
        .filter_map(|entry| {
            let status = status::status_kind(&entry.item);
            // normal / ignored / external 之类不是变更
            if status == "unknown" || entry.path == ".svnignore"
                || entry.path.split(['/', '\\']).any(|part| part.eq_ignore_ascii_case(".git"))
            {
                return None;
            }
            // SVN 冲突产生的辅助文件 (.mine, .rXXXX)
            if is_svn_conflict_artifact(&entry.path) {
                return None;
            }
            // 匹配 .svnignore 规则的文件（冲突文件始终显示）
            if status != "conflicted" && is_ignored_by_svnignore(&entry.path, &patterns) {
                return None;
            }
            Some(ChangeItem {
                path: entry.path,
                status: status.to_string(),
                vcs_type: "svn".to_string(),
                staged: false,
                worktree_status: None,
                original_path: None,
                is_dir: entry.is_dir,
            })
        })
        .collect())
}

/// SVN 冲突产生的辅助文件：.mine（本地版本）和 .rXXXX（指定版本）
fn is_svn_conflict_artifact(path: &str) -> bool {
    let name = std::path::Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");
    if name.ends_with(".mine") { return true; }
    // 匹配 filename.ext.rNNNN — 至少 4 位数字的 revision 号
    if let Some(rest) = name.rfind(".r") {
        let suffix = &name[rest + 2..];
        if suffix.len() >= 4 && suffix.chars().all(|c| c.is_ascii_digit()) {
            return true;
        }
    }
    false
}

/// 一条 `.svnignore` 规则，加载时编译一次，之后每次匹配都不再分配。
enum IgnorePattern {
    /// 以 / 结尾：匹配该目录本身及其下所有路径
    DirPrefix(String),
    /// 含 / 的 glob：从仓库根开始逐段匹配
    Anchored(Vec<PatternSegment>),
    /// 不含 / 的 glob：匹配任意层级的单个文件名
    Segment(PatternSegment),
    /// 不含通配符：整条路径相等，或以 "/模式" 结尾
    Exact(String),
}

enum PatternSegment {
    Star,
    Literal(String),
    Wildcard(Vec<WildcardAtom>),
}

enum WildcardAtom {
    Literal(char),
    AnyChar,
    Star,
}

impl IgnorePattern {
    fn matches(&self, path: &str) -> bool {
        match self {
            // 旧实现用 format!("/{p}") 拼前后缀，这里改成切片比较，语义相同
            IgnorePattern::DirPrefix(dir) => {
                path == dir.as_str()
                    || path
                        .strip_prefix(dir.as_str())
                        .is_some_and(|rest| rest.starts_with('/'))
            }
            IgnorePattern::Anchored(segments) => segments_match(path, segments),
            IgnorePattern::Segment(segment) => path.split('/').any(|part| segment.matches(part)),
            IgnorePattern::Exact(name) => {
                path == name.as_str()
                    || path
                        .strip_suffix(name.as_str())
                        .is_some_and(|head| head.ends_with('/'))
            }
        }
    }
}

impl PatternSegment {
    fn matches(&self, part: &str) -> bool {
        match self {
            PatternSegment::Star => true,
            PatternSegment::Literal(literal) => part == literal.as_str(),
            PatternSegment::Wildcard(atoms) => simple_wildcard_match(part, atoms),
        }
    }
}

impl WildcardAtom {
    fn matches_char(&self, ch: char) -> bool {
        match self {
            WildcardAtom::Literal(literal) => *literal == ch,
            WildcardAtom::AnyChar => true,
            // 旧实现的相等判断排在通配分支之前，文本里的字面 * 会被 '*' 原子按相等消费
            WildcardAtom::Star => ch == '*',
        }
    }
}

/// 从仓库根目录加载 .svnignore 中的忽略模式
/// `.svnignore` 解析结果缓存，键为仓库根路径，值为 (文件 mtime, 模式列表)。
///
/// 状态检查每 12 秒跑一次，旧实现每次都要重新读盘并重新解析一遍模式。
/// 以 mtime 作为失效条件：文件一改，下一次调用自然重读。
fn load_svnignore_patterns(root_path: &str) -> Arc<Vec<IgnorePattern>> {
    let svnignore = Path::new(root_path).join(".svnignore");
    let modified = std::fs::metadata(&svnignore)
        .ok()
        .and_then(|metadata| metadata.modified().ok());

    let cache = SVNIGNORE_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let mut cached = cache
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    if let Some((cached_modified, patterns)) = cached.get(root_path) {
        if *cached_modified == modified {
            return Arc::clone(patterns);
        }
    }

    // 文件不存在时 read_to_string 失败，unwrap_or_default 得到空模式表
    let patterns: Arc<Vec<IgnorePattern>> = Arc::new(parse_svnignore_patterns(
        &std::fs::read_to_string(&svnignore).unwrap_or_default(),
    ));

    cached.insert(root_path.to_string(), (modified, Arc::clone(&patterns)));
    patterns
}

/// 逐行 trim，跳过空行与 # 注释，其余编译成可复用的匹配结构
fn parse_svnignore_patterns(content: &str) -> Vec<IgnorePattern> {
    content
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(compile_pattern)
        .collect()
}

fn compile_pattern(pattern: &str) -> IgnorePattern {
    if pattern.ends_with('/') {
        IgnorePattern::DirPrefix(pattern.trim_end_matches('/').to_string())
    } else if pattern.contains('*') || pattern.contains('?') {
        if pattern.contains('/') {
            IgnorePattern::Anchored(pattern.split('/').map(compile_segment).collect())
        } else {
            IgnorePattern::Segment(compile_segment(pattern))
        }
    } else {
        IgnorePattern::Exact(pattern.to_string())
    }
}

fn compile_segment(segment: &str) -> PatternSegment {
    if segment == "*" {
        return PatternSegment::Star;
    }
    if !segment.contains('*') && !segment.contains('?') {
        return PatternSegment::Literal(segment.to_string());
    }
    PatternSegment::Wildcard(
        segment
            .chars()
            .map(|ch| match ch {
                '*' => WildcardAtom::Star,
                '?' => WildcardAtom::AnyChar,
                other => WildcardAtom::Literal(other),
            })
            .collect(),
    )
}

/// 检查文件路径是否匹配 .svnignore 中的任何模式
fn is_ignored_by_svnignore(change_path: &str, patterns: &[IgnorePattern]) -> bool {
    if patterns.is_empty() {
        return false;
    }
    let normalized = change_path.replace('\\', "/");
    patterns.iter().any(|pattern| pattern.matches(&normalized))
}

/// 路径逐段与模式比较，段数不同即不匹配（* 只在段内展开，不跨 /）
fn segments_match(path: &str, pattern: &[PatternSegment]) -> bool {
    let mut parts = path.split('/');
    for segment in pattern {
        match parts.next() {
            Some(part) => {
                if !segment.matches(part) {
                    return false;
                }
            }
            None => return false,
        }
    }
    parts.next().is_none()
}

/// 简单 glob 匹配：* 匹配一段字符、? 匹配一个字符（均按字符而非字节）
fn simple_wildcard_match(text: &str, pattern: &[WildcardAtom]) -> bool {
    let mut ti = 0usize;
    let mut pi = 0usize;
    let mut star_ti = 0usize;
    let mut star_pi = 0usize;
    let mut has_star = false;

    while let Some(ch) = text[ti..].chars().next() {
        if pi < pattern.len() && pattern[pi].matches_char(ch) {
            ti += ch.len_utf8();
            pi += 1;
        } else if pi < pattern.len() && matches!(pattern[pi], WildcardAtom::Star) {
            star_ti = ti;
            star_pi = pi;
            has_star = true;
            pi += 1;
        } else if has_star {
            // star_ti 恒为字符边界且小于 text.len()，None 分支只是兜底
            ti = match text[star_ti..].chars().next() {
                Some(star_ch) => star_ti + star_ch.len_utf8(),
                None => text.len(),
            };
            star_ti = ti;
            pi = star_pi + 1;
        } else {
            return false;
        }
    }
    while pi < pattern.len() && matches!(pattern[pi], WildcardAtom::Star) {
        pi += 1;
    }
    pi == pattern.len()
}

pub fn status_path_after_svn_status(line: &str) -> &str {
    // SVN status line format: <1-char status><6-char columns><space><path>
    // The status columns are always 8 chars wide total, so path starts at position 8
    if let Some(path) = line.get(8..) {
        return path.trim_start();
    }
    line.get(1..).unwrap_or("").trim_start()
}

pub fn svn_status_kind(status_code: char) -> &'static str {
    match status_code {
        'A' => "added",
        'M' => "modified",
        'D' => "deleted",
        'R' => "renamed",
        '?' => "untracked",
        '!' => "missing",
        'C' | '~' => "conflicted",
        _ => "unknown",
    }
}

pub fn svn_file_diff(root_path: &str, relative_path: &str) -> Result<String, String> {
    let target = svn_absolute_path(root_path, relative_path)?;
    let diff = run_svn_text(&svn_args(&["diff", &target]), cli::TIMEOUT_READ)?;
    Ok(if diff.trim().is_empty() {
        "当前文件没有可展示的 SVN diff，可能是仅属性变化或文件内容尚未加入版本控制。".to_string()
    } else {
        diff
    })
}

pub fn svn_commit_result(
    root_path: &str,
    message: &str,
    files: &[CommitFileRequest],
    exact_scope: bool,
) -> OperationResult {
    if exact_scope {
        // A pre-commit script may have changed the SVN working copy since preview.
        let current = match svn_status_changes(root_path) {
            Ok(changes) => changes,
            Err(message) => return failed_operation("commit", "svn", message, false),
        };
        if files.iter().any(|file| {
            !current.iter().any(|item| item.path == file.path && item.status == file.status
                && !matches!(item.status.as_str(), "missing" | "conflicted" | "unknown"))
        }) {
            return failed_operation("commit", "svn", "待提交路径已变化，请刷新并重新预览".into(), false);
        }
    }
    // 排除 .svnignore 自身
    let files: Vec<_> = files.iter().filter(|f| f.path != ".svnignore").cloned().collect();
    if files.is_empty() {
        return success_operation("commit", "svn", "SVN 无可提交文件（.svnignore 被排除）", String::new());
    }

    let normalized_paths = match normalized_commit_paths(&files) {
        Ok(paths) => paths,
        Err(error) => return failed_operation("commit", "svn", error, false),
    };

    // 先把所有待添加的路径解析出来，再批量交给 svn add。
    // 旧实现是"每个未版本化文件一次 svn add"：N 个文件就是 N 次进程启动。
    let mut add_paths = Vec::new();
    for file in files.iter().filter(|file| file.status == "untracked") {
        match svn_absolute_path(root_path, &file.path) {
            Ok(path) => add_paths.push(path),
            Err(error) => return failed_operation("commit", "svn", error, false),
        }
    }
    for chunk in chunk_arguments(add_paths) {
        let mut args = vec!["add".to_string()];
        if exact_scope { args.extend(["--depth".into(), "empty".into()]); }
        args.extend(chunk);
        if let Err(error) = run_svn_output(&args, cli::TIMEOUT_WRITE) {
            return failed_operation(
                "commit",
                "svn",
                svn_failure_warning(&error),
                is_missing_svn_cli_error(&error),
            );
        }
    }

    let mut commit_args = vec!["commit".to_string(), "-m".to_string(), message.to_string()];
    if exact_scope { commit_args.extend(["--depth".into(), "empty".into()]); }
    for path in normalized_paths {
        match svn_absolute_path(root_path, &path) {
            Ok(path) => commit_args.push(path),
            Err(error) => return failed_operation("commit", "svn", error, false),
        }
    }

    match run_svn_text(&commit_args, cli::TIMEOUT_WRITE) {
        Ok(output) => success_operation("commit", "svn", "SVN 提交完成", output),
        Err(error) => {
            // E155011: file is out of date — need to update first, then retry
            if !exact_scope && is_svn_out_of_date_error(&error) {
                match svn_update_for_commit(root_path) {
                    Ok(update_output) => {
                        let result = run_svn_text(&commit_args, cli::TIMEOUT_WRITE);
                        match result {
                            Ok(commit_output) => {
                                let combined = format!("[自动更新]\n{update_output}\n\n[提交]\n{commit_output}");
                                success_operation("commit", "svn", "SVN 更新后提交完成", combined)
                            }
                            Err(commit_error) => failed_operation(
                                "commit",
                                "svn",
                                svn_failure_warning(&commit_error),
                                is_missing_svn_cli_error(&commit_error),
                            ),
                        }
                    }
                    Err(update_error) => failed_operation(
                        "commit",
                        "svn",
                        svn_failure_warning(&update_error),
                        is_missing_svn_cli_error(&update_error),
                    ),
                }
            } else {
                failed_operation(
                    "commit",
                    "svn",
                    svn_failure_warning(&error),
                    is_missing_svn_cli_error(&error),
                )
            }
        }
    }
}

/// 重建工作副本元数据。仅在 `.svn` 确实不存在时执行，
/// 且只应由用户显式触发的命令调用。
///
/// 返回 `Ok(true)` 表示执行了重建，`Ok(false)` 表示元数据已存在、未做任何事。
///
/// 旧实现在 cleanup 失败时删掉 `.svn` 再重新 checkout，而 cleanup 会因为
/// 另一个 svn 进程持锁而失败 —— 于是健康的工作副本也可能在每次 update 时
/// 被全量重拉。这里把"修复"与"重建"分开：元数据在就绝不碰它。
pub fn rebuild_svn_workdir(path: &str, remote_url: &str) -> Result<bool, String> {
    let svn_dir = std::path::Path::new(path).join(".svn");
    if svn_dir.exists() {
        return Ok(false);
    }
    // Checkout --depth empty to create .svn metadata only (fast, no file download)
    run_svn_text(
        &svn_args(&["checkout", "--depth", "empty", remote_url, path]),
        cli::TIMEOUT_WRITE,
    )?;
    // Change ambient depth to infinity so subsequent update pulls all files
    run_svn_text(
        &svn_args(&[
            "update", "--accept", "postpone", "--non-interactive", "--set-depth", "infinity", path,
        ]),
        cli::TIMEOUT_WRITE,
    )?;
    Ok(true)
}

pub fn svn_update_result(path: &str, depth: Option<&str>) -> OperationResult {
    // Restore missing items first — `svn update` won't restore manually deleted directories
    let restore_output = svn_restore_missing(path);

    let mut args = vec!["update".to_string(), "--accept".into(), "postpone".into(), "--non-interactive".into()];
    match depth {
        Some(d) if d != "infinity" => {
            args.push("--depth".to_string());
            args.push(d.to_string());
        }
        _ => {
            args.push("--set-depth".to_string());
            args.push("infinity".to_string());
        }
    }
    args.push(path.to_string());
    match run_svn_text(&args, cli::TIMEOUT_WRITE) {
        Ok(output) => {
            let summary = parse_svn_update_output(&output);
            let combined = match restore_output {
                Ok(ref r) if !r.is_empty() => format!("[恢复缺失项]\n{r}\n\n[更新]\n{output}"),
                _ => output.clone(),
            };
            let restore_count = restore_output.as_ref().map_or(0, |r| r.lines().count());
            // 不再依赖 `output.contains("At revision")`：那是英文文案，中文 locale
            // 下恒为 false，"已是最新"这一支永远不会命中。与其给出无法验证的结论，
            // 不如统一表述为"无变化"。
            let msg = match (summary.total, restore_count) {
                (0, 0) => "SVN 更新完成（工作副本无变化）".to_string(),
                (u, 0) => format!("SVN 更新完成（{} 项）", u),
                (0, r) => format!("SVN 更新完成（恢复 {} 个缺失项）", r),
                (u, r) => format!("SVN 更新完成（恢复 {} 个缺失项，更新 {} 项）", r, u),
            };
            OperationResult {
                operation: "update".to_string(),
                vcs_type: "svn".to_string(),
                success: true,
                summary: msg,
                output: filter_svn_output(&combined),
                warning: None,
                missing_svn_cli: false,
            }
        }
        Err(error) => {
            let missing_svn_cli = is_missing_svn_cli_error(&error);
            let _ = cli::run_svn(&svn_args(&["cleanup", path]), cli::TIMEOUT_READ);
            try_cleanup_svn_workdir(path);
            OperationResult {
                operation: "update".to_string(),
                vcs_type: "svn".to_string(),
                success: false,
                summary: "SVN 更新失败".to_string(),
                output: String::new(),
                warning: Some(svn_failure_warning(&error)),
                missing_svn_cli,
            }
        }
    }
}

pub fn svn_update_streaming(
    app: &tauri::AppHandle,
    path: &str,
    depth: Option<&str>,
) -> OperationResult {
    // Restore missing items first — `svn update` won't restore manually deleted directories
    let restore_output = svn_restore_missing(path);

    let mut args = vec!["update".to_string(), "--accept".into(), "postpone".into(), "--non-interactive".into()];
    match depth {
        Some(d) if d != "infinity" => {
            args.push("--depth".to_string());
            args.push(d.to_string());
        }
        _ => {
            args.push("--set-depth".to_string());
            args.push("infinity".to_string());
        }
    }
    args.push(path.to_string());

    let line_emitter = app.clone();
    let repo_id = repository_id_for_path(app, path);
    let result = run_svn_streaming_for_repository(
        app,
        path,
        &args,
        cli::TIMEOUT_WRITE,
        move |_, line| {
            if let Some(id) = repo_id {
                let _ = line_emitter.emit(&format!("svn-update-line-{id}"), line);
            }
            let _ = line_emitter.emit("svn-update-line", line);
        },
    );

    match result {
        Ok(output) if output.success => {
            let summary = parse_svn_update_output(&output.stdout);
            let combined = match restore_output {
                Ok(ref r) if !r.is_empty() => format!("[恢复缺失项]\n{r}\n\n[更新]\n{}", output.stdout),
                _ => output.stdout.clone(),
            };
            let restore_count = restore_output.as_ref().map_or(0, |r| r.lines().count());
            // 同 svn_update_result：不依赖英文文案判断"已是最新"
            let msg = match (summary.total, restore_count) {
                (0, 0) => "SVN 更新完成（工作副本无变化）".to_string(),
                (u, 0) => format!("SVN 更新完成（{} 项）", u),
                (0, r) => format!("SVN 更新完成（恢复 {} 个缺失项）", r),
                (u, r) => format!("SVN 更新完成（恢复 {} 个缺失项，更新 {} 项）", r, u),
            };
            OperationResult {
                operation: "update".to_string(),
                vcs_type: "svn".to_string(),
                success: true,
                summary: msg,
                output: filter_svn_output(&combined),
                warning: None,
                missing_svn_cli: false,
            }
        }
        failure => {
            let (detail, partial_output) = match &failure {
                Ok(output) => (output.diagnostic(), filter_svn_output(&output.stdout)),
                Err(error) => (error.to_string(), String::new()),
            };
            let missing_svn_cli = is_missing_svn_cli_error(&detail);
            // If the update was cancelled or failed, try to clean up the locked .svn
            let _ = cli::run_svn(&svn_args(&["cleanup", path]), cli::TIMEOUT_READ);
            try_cleanup_svn_workdir(path);
            OperationResult {
                operation: "update".to_string(),
                vcs_type: "svn".to_string(),
                success: false,
                summary: "SVN 更新失败".to_string(),
                output: partial_output,
                warning: Some(svn_failure_warning(&detail)),
                missing_svn_cli,
            }
        }
    }
}

/// 按命令行长度上限把路径切成若干批。
///
/// svn 接受多个目标，一次传多个能把 N 次进程启动压成少数几次；但不能无限拼，
/// Windows 的命令行上限约 32767 字节，超了会直接启动失败。
/// 路径一律经 `Command::args` 传递（不经过 shell），因此无需考虑引号与转义，
/// 也不必像 `--targets` 文件那样担心读取方的编码 —— 中文路径对它完全透明。
fn chunk_arguments(paths: Vec<String>) -> Vec<Vec<String>> {
    const MAX_BYTES: usize = 24_000;

    let mut chunks: Vec<Vec<String>> = Vec::new();
    let mut current: Vec<String> = Vec::new();
    let mut current_bytes = 0usize;

    for path in paths {
        // +1 为参数之间的分隔符
        let cost = path.len() + 1;
        if !current.is_empty() && current_bytes + cost > MAX_BYTES {
            chunks.push(std::mem::take(&mut current));
            current_bytes = 0;
        }
        current_bytes += cost;
        current.push(path);
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    chunks
}

fn svn_absolute_path(root_path: &str, relative_path: &str) -> Result<String, String> {
    let relative = normalize_relative_path(relative_path)?;
    let joined = Path::new(root_path).join(relative.replace('/', std::path::MAIN_SEPARATOR_STR));
    // SVN interprets the last @ as a peg revision separator, even for local paths.
    let mut target = os_str_to_string(joined.as_os_str());
    if target.contains('@') {
        target.push('@');
    }
    Ok(target)
}

pub fn is_missing_svn_cli_error(error: &str) -> bool {
    let normalized = error.to_lowercase();
    normalized.contains("the system cannot find the file specified")
        || normalized.contains("program not found")
        || normalized.contains("找不到")
        // cli::svn_exe() 与 spawn 失败的文案用的是"未找到"
        || normalized.contains("未找到")
        || normalized.contains("os error 2")
        || normalized.contains("no such file or directory")
}

pub fn svn_status_warning(error: &str) -> String {
    svn_failure_warning(error)
}

pub fn is_svn_locked_error(error: &str) -> bool {
    let lower = error.to_lowercase();
    lower.contains("locked")
        || lower.contains("e155004")
        || lower.contains("e200033")
        || lower.contains("e155037")
        || lower.contains("previous operation has not finished")
        || lower.contains("run 'cleanup'")
        || lower.contains("run 'svn cleanup'")
}

/// 失败诊断文本：只保留 svn 的原始输出，供人排查。
///
/// 下一步建议不再在这里拼中文散文，而是由错误码分类出的 `advice` 字段承载
/// （见 `models::OperationResult` 的序列化），前端按语言渲染。
pub fn svn_failure_warning(error: &str) -> String {
    error.trim().to_string()
}

pub fn svn_has_remote_updates(path: &str) -> Result<bool, String> {
    // Compare local working copy revision against latest server revision.
    // This is more reliable than `svn status -u` which checks per-file.
    let local_rev = svn_info(path)
        .ok()
        .and_then(|info| parse_svn_info_item(&info, "Revision"))
        .and_then(|r| r.parse::<i64>().ok());
    let head_output = run_svn_text(&svn_args(&["info", "-r", "HEAD", path]), cli::TIMEOUT_READ)?;
    let head_rev = parse_svn_info_item(&head_output, "Revision")
        .and_then(|r| r.parse::<i64>().ok());
    match (local_rev, head_rev) {
        (Some(local), Some(head)) => Ok(head > local),
        (None, _) => Err("无法获取本地 SVN 版本号".to_string()),
        (_, None) => Err("无法解析服务器 HEAD 版本号".to_string()),
    }
}

fn normalized_commit_paths(files: &[CommitFileRequest]) -> Result<Vec<String>, String> {
    files
        .iter()
        .map(|file| normalize_relative_path(&file.path))
        .collect::<Result<Vec<_>, _>>()
}

// ── SVN Remote File Browsing ──────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvnRemoteEntry {
    pub name: String,
    pub entry_type: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvnRemoteDirectory {
    pub entries: Vec<SvnRemoteEntry>,
    pub path: String,
    pub parent_path: Option<String>,
}

pub fn svn_remote_list(url: &str) -> Result<SvnRemoteDirectory, String> {
    // Use --xml for reliable parsing (svn list output has variable-width columns)
    let output = run_svn_text(&svn_args(&["list", "--xml", url]), cli::TIMEOUT_READ)?;

    let mut entries: Vec<SvnRemoteEntry> = parse_svn_list_xml(&output);
    sort_svn_remote_entries(&mut entries);

    let path = url.to_string();
    // Build parent path by removing the last path segment
    let trimmed_url = url.trim_end_matches('/');
    let parent_path = if let Some(idx) = trimmed_url.rfind('/') {
        let parent = trimmed_url[..idx].to_string();
        // Only show parent if it's not just the scheme+host
        if parent.len() > 10 {
            Some(parent)
        } else {
            None
        }
    } else {
        None
    };

    Ok(SvnRemoteDirectory {
        entries,
        path,
        parent_path,
    })
}

fn parse_svn_list_xml(xml: &str) -> Vec<SvnRemoteEntry> {
    let mut entries = Vec::new();
    let bytes = xml.as_bytes();
    let len = bytes.len();
    let mut pos = 0;

    while pos < len {
        // Look for <entry
        if pos + 6 < len && &bytes[pos..pos+6] == b"<entry" {
            // Find kind attribute in the entry tag
            let entry_slice = &xml[pos..];
            let mut entry_kind = "file";
            if let Some(ks) = entry_slice.find("kind=\"") {
                let after = &entry_slice[ks+6..];
                if let Some(end) = after.find('"') {
                    entry_kind = &after[..end];
                }
            }

            // Find <name> tag, search from pos
            let name_slice = &xml[pos..];
            if let Some(name_start) = name_slice.find("<name>") {
                let after_name = &name_slice[name_start+6..];
                if let Some(name_end) = after_name.find("</name>") {
                    let name = &after_name[..name_end];
                    let name_clean = name.trim_end_matches('/');
                    if !name_clean.is_empty() {
                        entries.push(SvnRemoteEntry {
                            name: name_clean.to_string(),
                            entry_type: if entry_kind == "dir" { "directory" } else { "file" }.to_string(),
                        });
                    }
                }
            }

            // Skip past </entry>
            if let Some(entry_end) = xml[pos..].find("</entry>") {
                pos += entry_end + 8;
            } else {
                break;
            }
        } else {
            pos += 1;
        }
    }

    entries
}

fn sort_svn_remote_entries(entries: &mut [SvnRemoteEntry]) {
    entries.sort_by(|left, right| {
        let left_is_dir = left.entry_type == "directory";
        let right_is_dir = right.entry_type == "directory";
        right_is_dir
            .cmp(&left_is_dir)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
}

pub fn svn_remote_cat(url: &str) -> Result<String, String> {
    run_svn_text(&svn_args(&["cat", url]), cli::TIMEOUT_READ)
}

// ── SVN 分支操作 ──────────────────────────────────────────────────────────

fn svn_args(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).to_string()).collect()
}

/// 旧 `run_command_args` 的等价物：失败按 E 错误码分类后转成 String。
fn run_svn_output(args: &[String], timeout: Duration) -> Result<cli::SvnOutput, String> {
    cli::run_svn(args, timeout)
        .map_err(String::from)?
        .into_result()
        .map_err(String::from)
}

fn run_svn_text(args: &[String], timeout: Duration) -> Result<String, String> {
    run_svn_output(args, timeout).map(|output| output.stdout)
}

pub fn svn_list_branches(path: &str) -> Result<Vec<BranchInfo>, String> {
    let base_url = run_svn_text(
        &svn_args(&["info", "--show-item", "relative-url", path]),
        cli::TIMEOUT_READ,
    )?;
    let base_url = base_url.trim().to_string();

    let mut branches = vec![BranchInfo {
        name: format!("trunk ({base_url})"),
        is_current: !base_url.contains("branches"),
    }];

    // 列分支是尽力而为：仓库没有 branches 目录时只返回 trunk，不算失败
    let branches_url = format!("{}/../branches", base_url.trim_end_matches("/trunk"));
    if let Ok(list) = run_svn_text(&svn_args(&["ls", &branches_url]), cli::TIMEOUT_READ) {
        for line in list.lines() {
            let name = line.trim().trim_end_matches('/');
            if !name.is_empty() {
                branches.push(BranchInfo {
                    is_current: base_url.contains(&format!("branches/{name}")),
                    name: name.to_string(),
                });
            }
        }
    }

    Ok(branches)
}

pub fn svn_switch(path: &str, branch: &str) -> Result<String, String> {
    run_svn_text(&svn_args(&["switch", branch, path]), cli::TIMEOUT_WRITE)
}

// ── SVN wc.db helpers ─────────────────────────────────────────────────────

fn detect_svn_metadata_from_wc_db(path: &Path) -> Result<SvnMetadata, String> {
    let wc_db_path =
        find_svn_wc_db(path).ok_or_else(|| "未找到 SVN 工作副本数据库".to_string())?;
    let connection = Connection::open(wc_db_path).map_err(|error| error.to_string())?;

    let remote_url = svn_wc_remote_url(&connection)?;
    let revision = svn_wc_revision(&connection)?;

    Ok(SvnMetadata {
        remote_url,
        revision,
    })
}

/// 只读本地 wc.db，不联网也不启动 svn 进程，供操作成功后的 revision 回写使用。
pub fn svn_local_revision(path: &str) -> Option<String> {
    let wc_db_path = find_svn_wc_db(Path::new(path))?;
    let connection = Connection::open(wc_db_path).ok()?;
    svn_wc_revision(&connection).ok().flatten()
}

fn find_svn_wc_db(path: &Path) -> Option<PathBuf> {
    let mut cursor = if path.is_file() {
        path.parent()?.to_path_buf()
    } else {
        path.to_path_buf()
    };

    loop {
        let wc_db_path = cursor.join(".svn").join("wc.db");
        if wc_db_path.exists() {
            return Some(wc_db_path);
        }

        if !cursor.pop() {
            return None;
        }
    }
}

fn svn_wc_remote_url(connection: &Connection) -> Result<Option<String>, String> {
    connection
        .query_row(
            "SELECT repository.root, nodes.repos_path
             FROM nodes
             JOIN repository ON nodes.repos_id = repository.id
             WHERE nodes.local_relpath = ''
             ORDER BY nodes.op_depth DESC
             LIMIT 1",
            [],
            |row| {
                let root: String = row.get(0)?;
                let repos_path: Option<String> = row.get(1)?;
                Ok(join_svn_url(&root, repos_path.as_deref().unwrap_or("")))
            },
        )
        .optional()
        .map_err(|error| error.to_string())
}

fn svn_wc_revision(connection: &Connection) -> Result<Option<String>, String> {
    connection
        .query_row(
            "SELECT MAX(revision)
             FROM nodes
             WHERE revision IS NOT NULL AND revision >= 0",
            [],
            |row| row.get::<_, Option<i64>>(0),
        )
        .optional()
        .map(|value| value.flatten().map(|revision| revision.to_string()))
        .map_err(|error| error.to_string())
}

fn join_svn_url(root: &str, repos_path: &str) -> String {
    if repos_path.is_empty() {
        root.to_string()
    } else {
        format!(
            "{}/{}",
            root.trim_end_matches('/'),
            repos_path.trim_start_matches('/')
        )
    }
}

pub fn repository_relative_change_path(path: &str, root_path: &str) -> String {
    let normalized_path =
        crate::db::strip_windows_extended_path_prefix(path).replace('\\', "/");
    let normalized_root =
        crate::db::strip_windows_extended_path_prefix(root_path).replace('\\', "/");
    let root = normalized_root.trim_end_matches('/');

    if let Some(rest) = normalized_path.strip_prefix(root) {
        return rest.trim_start_matches('/').to_string();
    }

    let lower_path = normalized_path.to_lowercase();
    let lower_root = root.to_lowercase();
    if lower_path.starts_with(&lower_root) {
        return normalized_path[root.len()..]
            .trim_start_matches('/')
            .to_string();
    }

    if let (Ok(root), Ok(candidate)) = (
        std::path::Path::new(root_path).canonicalize(),
        std::path::Path::new(path).canonicalize(),
    ) {
        if let Ok(relative) = candidate.strip_prefix(root) {
            return os_str_to_string(relative.as_os_str()).replace('\\', "/");
        }
    }

    normalized_path
}

pub fn parse_svn_ignore_recursive(output: &str) -> Vec<crate::models::SvnIgnoreEntry> {
    let mut entries = Vec::new();
    let mut current_dir: Option<String> = None;
    let mut current_rules: Vec<String> = Vec::new();

    for line in output.lines() {
        if line.trim().is_empty() {
            if let Some(dir) = current_dir.take() {
                entries.push(crate::models::SvnIgnoreEntry {
                    directory: dir,
                    rules: std::mem::take(&mut current_rules),
                });
            }
            continue;
        }

        if let Some((dir, first_rule)) = line.split_once(" - ") {
            if let Some(prev_dir) = current_dir.take() {
                entries.push(crate::models::SvnIgnoreEntry {
                    directory: prev_dir,
                    rules: std::mem::take(&mut current_rules),
                });
            }
            current_dir = Some(dir.to_string());
            if !first_rule.is_empty() {
                current_rules.push(first_rule.to_string());
            }
        } else if current_dir.is_some() {
            current_rules.push(line.to_string());
        }
    }

    if let Some(dir) = current_dir {
        if !current_rules.is_empty() {
            entries.push(crate::models::SvnIgnoreEntry {
                directory: dir,
                rules: current_rules,
            });
        }
    }

    entries
}

// ── SVN Revert ───────────────────────────────────────────────────────────────

pub fn svn_revert(root_path: &str, relative_path: &str) -> OperationResult {
    let path = match svn_absolute_path(root_path, relative_path) {
        Ok(p) => p,
        Err(e) => return failed_operation("revert", "svn", e, false),
    };
    match run_svn_text(&svn_args(&["revert", &path]), cli::TIMEOUT_READ) {
        Ok(output) => success_operation("revert", "svn", "SVN revert 完成", output),
        Err(error) => failed_operation(
            "revert",
            "svn",
            svn_failure_warning(&error),
            is_missing_svn_cli_error(&error),
        ),
    }
}

// ── SVN Cleanup ───────────────────────────────────────────────────────────────

pub fn svn_cleanup(root_path: &str) -> OperationResult {
    match run_svn_text(&svn_args(&["cleanup", root_path]), cli::TIMEOUT_READ) {
        Ok(output) => success_operation("cleanup", "svn", "SVN cleanup 完成", output),
        Err(error) => failed_operation("cleanup", "svn", format!("SVN cleanup 失败：{error}"), false),
    }
}

/// Streaming cleanup with progress output (cancellable).
pub fn svn_cleanup_streaming(app: &tauri::AppHandle, path: &str) -> OperationResult {
    let line_emitter = app.clone();
    let result = run_svn_streaming_for_repository(
        app,
        path,
        &svn_args(&["cleanup", path]),
        cli::TIMEOUT_READ,
        move |_, line| {
            let _ = line_emitter.emit("svn-update-line", line);
        },
    );

    match result {
        Ok(output) if output.success => {
            success_operation("cleanup", "svn", "SVN cleanup 完成", output.stdout)
        }
        Ok(output) => {
            // 旧实现在这里删掉 .svn 后仍然返回 success，用户看到"已修复"，
            // 实际工作副本元数据已被清空，只能全量重新拉取。
            failed_operation(
                "cleanup",
                "svn",
                format!("SVN cleanup 失败：{}", output.diagnostic()),
                false,
            )
        }
        Err(error) => failed_operation("cleanup", "svn", format!("SVN cleanup 失败：{error}"), false),
    }
}

// ── SVN Resolve (mark as resolved) ────────────────────────────────────────────

pub fn svn_resolve(root_path: &str, relative_path: &str) -> OperationResult {
    svn_resolve_accept(root_path, relative_path, "working")
}

/// SVN conflict resolution with configurable accept type:
/// - "base"     → discard both local and server changes, revert to base
/// - "working"  → keep current working copy (default resolve)
/// - "mine-full" → keep local version, discard server changes
/// - "theirs-full" → accept server version, discard local changes
pub fn svn_resolve_accept(root_path: &str, relative_path: &str, accept: &str) -> OperationResult {
    let path = match svn_absolute_path(root_path, relative_path) {
        Ok(p) => p,
        Err(e) => return failed_operation("resolve", "svn", e, false),
    };
    let label = match accept {
        "base" => "接受原始版本",
        "mine-full" => "接受本地版本",
        "theirs-full" => "接受服务器版本",
        _ => "标记已解决",
    };
    match run_svn_text(&svn_args(&["resolve", "--accept", accept, &path]), cli::TIMEOUT_READ) {
        Ok(output) => {
            let summary = format!("SVN resolve ({label}) 完成");
            success_operation("resolve", "svn", &summary, output)
        }
        Err(error) => failed_operation(
            "resolve",
            "svn",
            svn_failure_warning(&error),
            is_missing_svn_cli_error(&error),
        ),
    }
}

// ── Missing item detection and restore ─────────────────────────────────────

/// Detect missing items from `svn status` output (lines starting with `!`).
fn svn_missing_paths(root_path: &str) -> Vec<String> {
    let output = match run_svn_text(&svn_args(&["status", root_path]), cli::TIMEOUT_READ) {
        Ok(o) => o,
        Err(_) => return Vec::new(),
    };
    output
        .lines()
        .filter_map(|line| {
            if line.starts_with('!') {
                let path = status_path_after_svn_status(line).trim().to_string();
                if path.is_empty() { None } else { Some(path) }
            } else {
                None
            }
        })
        .collect()
}

/// Restore missing items by running `svn revert` on each path.
/// Returns the revert output combined, or an error if any revert fails.
fn svn_restore_missing(root_path: &str) -> Result<String, String> {
    let missing = svn_missing_paths(root_path);
    if missing.is_empty() {
        return Ok(String::new());
    }
    // 先把缺失路径全部解析出来，再分批 revert。
    // 旧实现是"每个缺失文件一次 svn revert"，而这一步在每次 update 前都会跑。
    let mut absolute_paths = Vec::with_capacity(missing.len());
    for rel_path in &missing {
        absolute_paths.push(svn_absolute_path(root_path, rel_path)?);
    }

    let mut combined = String::new();
    for chunk in chunk_arguments(absolute_paths) {
        let mut args = vec!["revert".to_string()];
        args.extend(chunk);
        let output = run_svn_text(&args, cli::TIMEOUT_READ)?;
        if !combined.is_empty() {
            combined.push('\n');
        }
        combined.push_str(&output);
    }
    Ok(combined)
}

/// Remove SVN summary/meta lines from update output, keeping only file-level changes.
/// File lines start with U/A/D/G/C/E or space; step labels start with ──.
fn filter_svn_output(raw: &str) -> String {
    raw.lines()
        .filter(|line| {
            let trimmed = line.trim_start();
            if trimmed.is_empty() { return true; }
            let first = trimmed.chars().next().unwrap_or(' ');
            matches!(first, 'U' | 'A' | 'D' | 'G' | 'C' | 'E' | ' ')
                || trimmed.starts_with("──")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

// ── 流式执行 helper ────────────────────────────────────────────────────────

/// 流式路径的调用方只传路径；按仓库取消需要 id，因此先按路径反查。
/// 查不到（例如 checkout 期间仓库记录尚未落库）时退回不登记的流式执行。
fn run_svn_streaming_for_repository<F>(
    app: &tauri::AppHandle,
    path: &str,
    args: &[String],
    timeout: Duration,
    on_line: F,
) -> Result<cli::SvnOutput, error::SvnError>
where
    F: Fn(bool, &str) + Send + Sync + 'static,
{
    match repository_id_for_path(app, path) {
        Some(repository_id) => cli::run_svn_cancellable(repository_id, args, timeout, on_line),
        None => cli::run_svn_streaming(args, timeout, on_line),
    }
}

fn repository_id_for_path(app: &tauri::AppHandle, path: &str) -> Option<i64> {
    let connection = crate::db::open_database(app).ok()?;
    let mut candidates = vec![path.to_string()];
    if let Ok(normalized) = crate::db::normalize_existing_path(path.to_string()) {
        if let Ok(display) = crate::db::path_to_display_string(&normalized) {
            if !candidates.contains(&display) {
                candidates.push(display);
            }
        }
    }
    candidates.into_iter().find_map(|candidate| {
        crate::db::find_repository_by_path(&connection, &candidate)
            .ok()
            .flatten()
            .map(|repository| repository.id)
    })
}

// ── SVN Force Update (Clean → Revert → Update to latest) ──────────────────

/// Execute a single SVN step for the force-update pipeline, emitting output lines.
fn svn_force_step(
    app: &tauri::AppHandle,
    path: &str,
    args: &[String],
    label: &str,
    timeout: Duration,
) -> Result<String, String> {
    let _ = app.emit("svn-update-line", &format!("── {label} ──"));
    let line_emitter = app.clone();
    let output =
        run_svn_streaming_for_repository(app, path, args, timeout, move |_, line| {
            let _ = line_emitter.emit("svn-update-line", line);
        })
        .map_err(String::from)?;

    if output.success {
        Ok(output.stdout)
    } else if output.stderr.trim().is_empty() {
        Err(output.stdout)
    } else {
        Err(output.stderr)
    }
}

/// Non-streaming force update: cleanup → revert -R → update.
pub fn svn_update_force(root_path: &str, depth: Option<&str>) -> OperationResult {
    let mut combined = String::new();

    // 1. Cleanup — also remove unversioned & ignored items for a truly clean slate
    match run_svn_text(
        &svn_args(&[
            "cleanup",
            "--remove-unversioned",
            "--remove-ignored",
            root_path,
        ]),
        cli::TIMEOUT_READ,
    ) {
        Ok(out) => {
            combined.push_str("[Cleanup]\n");
            combined.push_str(&out);
            combined.push_str("\n\n");
        }
        Err(e) => {
            combined.push_str(&format!("[Cleanup] 失败 (继续执行): {e}\n\n"));
        }
    }

    // 2. Revert -R (recursive)
    match run_svn_text(&svn_args(&["revert", "-R", root_path]), cli::TIMEOUT_READ) {
        Ok(out) => {
            combined.push_str("[Revert -R]\n");
            combined.push_str(&out);
            combined.push_str("\n\n");
        }
        Err(e) => {
            return failed_operation(
                "update",
                "svn",
                svn_failure_warning(&e),
                is_missing_svn_cli_error(&e),
            );
        }
    }

    // 3. Update — use --set-depth to fix ambient depth after recreate
    let mut update_args = vec!["update".to_string(), "--accept".into(), "postpone".into(), "--non-interactive".into()];
    match depth {
        Some(d) if d != "infinity" => {
            update_args.push("--depth".to_string());
            update_args.push(d.to_string());
        }
        _ => {
            update_args.push("--set-depth".to_string());
            update_args.push("infinity".to_string());
        }
    }
    update_args.push(root_path.to_string());
    match run_svn_text(&update_args, cli::TIMEOUT_WRITE) {
        Ok(out) => {
            combined.push_str("[Update]\n");
            combined.push_str(&out);
            let summary = parse_svn_update_output(&out);
            // 不再用 `out.contains("At revision")` 判断"已是最新"：那是英文文案，
            // 中文 locale 下恒为 false。更重要的是，强制更新此前已执行过
            // revert -R 与 cleanup，所以"没有文件变化"并不代表什么都没发生。
            let msg = if summary.total > 0 {
                format!("SVN 强制更新完成（更新 {} 项）", summary.total)
            } else {
                "SVN 强制更新完成（工作副本无文件变化，本地改动已按强制更新语义还原）".to_string()
            };
            success_operation("update", "svn", &msg, combined)
        }
        Err(error) => {
            let missing_svn_cli = is_missing_svn_cli_error(&error);
            let _ = cli::run_svn(&svn_args(&["cleanup", root_path]), cli::TIMEOUT_READ);
            try_cleanup_svn_workdir(root_path);
            OperationResult {
                operation: "update".to_string(),
                vcs_type: "svn".to_string(),
                success: false,
                summary: "SVN 强制更新失败".to_string(),
                output: filter_svn_output(&combined),
                warning: Some(svn_failure_warning(&error)),
                missing_svn_cli,
            }
        }
    }
}

/// Streaming force update: cleanup → revert -R → update, all with real-time output.
pub fn svn_update_force_streaming(
    app: &tauri::AppHandle,
    path: &str,
    depth: Option<&str>,
) -> OperationResult {
    let mut combined = String::new();

    // 1. Cleanup — also remove unversioned & ignored items for a truly clean slate
    match svn_force_step(
        app,
        path,
        &svn_args(&[
            "cleanup",
            "--remove-unversioned",
            "--remove-ignored",
            path,
        ]),
        "Cleanup",
        cli::TIMEOUT_READ,
    ) {
        Ok(out) => {
            let label = "[Cleanup]\n";
            let _ = app.emit("svn-update-line", label);
            combined.push_str(label);
            combined.push_str(&out);
            combined.push_str("\n");
        }
        Err(e) => {
            let warn = format!("[Cleanup] 失败 (继续执行): {e}\n");
            let _ = app.emit("svn-update-line", &warn);
            combined.push_str(&warn);
            combined.push('\n');
        }
    }

    // 2. Revert -R
    match svn_force_step(
        app,
        path,
        &svn_args(&["revert", "-R", path]),
        "Revert -R",
        cli::TIMEOUT_READ,
    ) {
        Ok(out) => {
            let label = "[Revert -R]\n";
            let _ = app.emit("svn-update-line", label);
            combined.push_str(label);
            combined.push_str(&out);
            combined.push_str("\n");
        }
        Err(e) => {
            let _ = cli::run_svn(&svn_args(&["cleanup", path]), cli::TIMEOUT_READ);
            try_cleanup_svn_workdir(path);
            return OperationResult {
                operation: "update".to_string(),
                vcs_type: "svn".to_string(),
                success: false,
                summary: "SVN 强制更新失败".to_string(),
                output: filter_svn_output(&combined),
                warning: Some(svn_failure_warning(&e)),
                missing_svn_cli: is_missing_svn_cli_error(&e),
            };
        }
    }

    // 3. Update — use --set-depth to fix ambient depth after recreate
    let mut update_args = vec!["update".to_string(), "--accept".into(), "postpone".into(), "--non-interactive".into()];
    match depth {
        Some(d) if d != "infinity" => {
            update_args.push("--depth".to_string());
            update_args.push(d.to_string());
        }
        _ => {
            update_args.push("--set-depth".to_string());
            update_args.push("infinity".to_string());
        }
    }
    update_args.push(path.to_string());
    match svn_force_step(app, path, &update_args, "Update", cli::TIMEOUT_WRITE) {
        Ok(out) => {
            let label = "[Update]\n";
            let _ = app.emit("svn-update-line", label);
            combined.push_str(label);
            combined.push_str(&out);
            let summary = parse_svn_update_output(&out);
            // 不再用 `out.contains("At revision")` 判断"已是最新"：那是英文文案，
            // 中文 locale 下恒为 false。更重要的是，强制更新此前已执行过
            // revert -R 与 cleanup，所以"没有文件变化"并不代表什么都没发生。
            let msg = if summary.total > 0 {
                format!("SVN 强制更新完成（更新 {} 项）", summary.total)
            } else {
                "SVN 强制更新完成（工作副本无文件变化，本地改动已按强制更新语义还原）".to_string()
            };
            OperationResult {
                operation: "update".to_string(),
                vcs_type: "svn".to_string(),
                success: true,
                summary: msg,
                output: filter_svn_output(&combined),
                warning: None,
                missing_svn_cli: false,
            }
        }
        Err(e) => {
            let missing_svn_cli = is_missing_svn_cli_error(&e);
            let _ = cli::run_svn(&svn_args(&["cleanup", path]), cli::TIMEOUT_READ);
            try_cleanup_svn_workdir(path);
            OperationResult {
                operation: "update".to_string(),
                vcs_type: "svn".to_string(),
                success: false,
                summary: "SVN 强制更新失败".to_string(),
                output: filter_svn_output(&combined),
                warning: Some(svn_failure_warning(&e)),
                missing_svn_cli,
            }
        }
    }
}

/// Check if the error indicates a file is out of date (someone else committed a newer version).
pub fn is_svn_out_of_date_error(error: &str) -> bool {
    let lower = error.to_lowercase();
    lower.contains("out of date") || lower.contains("e155011")
}

/// Run `svn update` to bring the working copy up to date before retrying commit.
/// 提交前因 out-of-date 触发的自动更新。
///
/// 必须带 `--non-interactive` 与 `--accept postpone`：否则遇到冲突时 svn 会停下
/// 等待交互输入，而 stdin 已被置空，结果只会是一个难以理解的失败；
/// `--accept postpone` 则保证工作副本不会停在半交互状态让随后的提交误报。
fn svn_update_for_commit(root_path: &str) -> Result<String, String> {
    run_svn_text(
        &svn_args(&[
            "update",
            "--accept",
            "postpone",
            "--non-interactive",
            root_path,
        ]),
        cli::TIMEOUT_WRITE,
    )
}

/// Check if the error is a tree conflict or empty directory issue
pub fn is_svn_tree_conflict_error(error: &str) -> bool {
    let lower = error.to_lowercase();
    lower.contains("tree conflict")
        || lower.contains("e155015")
        || lower.contains("e155017")
        || lower.contains("e155023")
        || lower.contains("e155024")
        || lower.contains("is not a working copy")
        || lower.contains("e155036")
}

// ── SVN Log ───────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvnCommitLog {
    pub revision: i64,
    pub author: String,
    pub date: String,
    pub message: String,
}

pub fn svn_log(root_path: &str, max_count: usize) -> Result<Vec<SvnCommitLog>, String> {
    let output = run_svn_text(
        &svn_args(&[
            "log",
            root_path,
            "-l",
            &max_count.to_string(),
            "-r",
            "HEAD:1",
            "--xml",
        ]),
        cli::TIMEOUT_READ,
    )?;

    Ok(parse_svn_log_xml(&output))
}

pub fn svn_show_detail(root_path: &str, revision: i64) -> Result<crate::git::CommitDetail, String> {
    // Get metadata via svn log -r <rev> in XML format
    let log_output = run_svn_text(
        &svn_args(&["log", root_path, "-r", &revision.to_string(), "--xml"]),
        cli::TIMEOUT_READ,
    )?;
    let author = extract_xml_tag(&log_output, "author").unwrap_or_default();
    let date = extract_xml_tag(&log_output, "date").unwrap_or_default();
    let message = extract_xml_tag(&log_output, "msg").unwrap_or_default();

    // Get changed files via svn log -v
    let verbose_output = run_svn_text(
        &svn_args(&["log", root_path, "-v", "-r", &revision.to_string(), "--xml"]),
        cli::TIMEOUT_READ,
    )?;
    let files = parse_svn_log_verbose_paths(&verbose_output);

    // Get full diff
    let diff = run_svn_text(
        &svn_args(&["diff", "-c", &revision.to_string(), root_path]),
        cli::TIMEOUT_READ,
    )
    .unwrap_or_default();

    Ok(crate::git::CommitDetail {
        hash: format!("r{revision}"),
        author,
        date,
        message,
        files,
        diff,
    })
}

fn parse_svn_log_verbose_paths(xml: &str) -> Vec<crate::git::CommitFileChange> {
    let mut files = Vec::new();
    let mut pos = 0;
    let len = xml.len();
    while pos < len {
        if pos + 5 < len && &xml.as_bytes()[pos..pos+5] == b"<path" {
            let slice = &xml[pos..];
            let path_end = slice.find('>').unwrap_or(0);
            let tag = &slice[..path_end];
            // Look for action= attribute
            let action = if let Some(as_) = tag.find("action=\"") {
                let after = &tag[as_ + 8..];
                if let Some(end) = after.find('"') {
                    match &after[..end] {
                        "A" => "added",
                        "M" => "modified",
                        "D" => "deleted",
                        "R" => "renamed",
                        _ => "modified",
                    }
                } else { "modified" }
            } else { "modified" };
            let text_start = path_end + 1;
            let remaining = &slice[text_start..];
            if let Some(text_end) = remaining.find("</path>") {
                let path = remaining[..text_end].to_string();
                if !path.is_empty() {
                    files.push(crate::git::CommitFileChange {
                        path,
                        change_type: action.to_string(),
                    });
                }
                pos += text_start + text_end + 7;
            } else {
                pos += 1;
            }
        } else {
            pos += 1;
        }
    }
    files
}

fn parse_svn_log_xml(xml: &str) -> Vec<SvnCommitLog> {
    let mut logs = Vec::new();
    let mut pos = 0;
    let len = xml.len();

    while pos < len {
        let slice = &xml[pos..];
        let entry_start = slice.find("<logentry");
        match entry_start {
            Some(s) => {
                pos += s;
                let entry_slice = &xml[pos..];

                let revision = if let Some(rs) = entry_slice.find("revision=\"") {
                    let after = &entry_slice[rs + 10..];
                    if let Some(end) = after.find('"') {
                        after[..end].parse::<i64>().ok().unwrap_or(0)
                    } else {
                        0
                    }
                } else {
                    0
                };

                let logentry_end = entry_slice.find("</logentry>").unwrap_or(entry_slice.len());
                let content = &entry_slice[..logentry_end];

                let author = extract_xml_tag(content, "author").unwrap_or_default();
                let date = extract_xml_tag(content, "date").unwrap_or_default();
                let msg = extract_xml_tag(content, "msg").unwrap_or_default();

                logs.push(SvnCommitLog {
                    revision,
                    author,
                    date,
                    message: msg,
                });

                pos += logentry_end + 11;
            }
            None => break,
        }
    }

    logs
}

fn extract_xml_tag(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = xml.find(&open)?;
    let after = &xml[start + open.len()..];
    let end = after.find(&close)?;
    let value = after[..end].trim();
    if value.is_empty() { None } else { Some(value.to_string()) }
}

// ── SVN Update 输出解析 ────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvnUpdateSummary {
    pub items: Vec<SvnUpdateItem>,
    pub total: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvnUpdateItem {
    pub action: String,
    pub path: String,
}

pub fn parse_svn_update_output(output: &str) -> SvnUpdateSummary {
    let items: Vec<SvnUpdateItem> = output
        .lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.len() < 3 {
                return None;
            }
            let action = line.chars().next()?;
            match action {
                'A' | 'D' | 'U' | 'G' | 'C' | 'E' => {
                    let rest = &line[1..];
                    if !rest.starts_with(|c: char| c == ' ' || c == '\t') {
                        return None;
                    }
                    let path = rest.trim().to_string();
                    if path.is_empty() {
                        None
                    } else {
                        Some(SvnUpdateItem {
                            action: action.to_string(),
                            path,
                        })
                    }
                }
                _ => None,
            }
        })
        .collect();

    SvnUpdateSummary {
        total: items.len(),
        items,
    }
}

// ── SVN Checkout Helpers ────────────────────────────────────────────────────

/// 进度轮询的检查间隔：取消时最多多等这么久
const POLL_TICK: Duration = Duration::from_millis(250);
const POLL_INITIAL_INTERVAL: Duration = Duration::from_secs(1);
const MAX_POLL_INTERVAL: Duration = Duration::from_secs(15);
/// 单次目录扫描的目录项上限：超出后退化为近似值，避免超大工作副本被反复全量遍历
const DIR_SCAN_ENTRY_BUDGET: usize = 50_000;

fn run_single_update(app: &tauri::AppHandle, path: &str) -> (bool, String) {
    let args: Vec<String> = svn_args(&[
        "update",
        "--accept",
        "postpone",
        "--non-interactive",
        "--set-depth",
        "infinity",
        path,
    ]);

    // 采样而非每秒全量扫描：全量 dir_size 在大仓库上会持续制造磁盘 I/O，
    // 采样间隔逐次翻倍（上限 MAX_POLL_INTERVAL），取消时最多多等 POLL_TICK。
    let path_owned = path.to_string();
    let app_poll = app.clone();
    let running = std::sync::Arc::new(AtomicBool::new(true));
    let running_clone = running.clone();
    let poller = std::thread::spawn(move || {
        let mut last_size: u64 = 0;
        let mut interval = POLL_INITIAL_INTERVAL;
        let mut next_scan = Instant::now() + interval;
        while running_clone.load(Ordering::Relaxed) {
            std::thread::sleep(POLL_TICK);
            if Instant::now() < next_scan {
                continue;
            }
            let size_bytes = dir_size(&path_owned);
            let size_mb = size_bytes as f64 / (1024.0 * 1024.0);
            let speed_kbps = if size_bytes > last_size { (size_bytes - last_size) as f64 / 1024.0 } else { 0.0 };
            last_size = size_bytes;
            let stats = CloneProgressStats { files: 0, size_mb: Some(size_mb), speed_kbps: if speed_kbps > 0.0 { Some(speed_kbps) } else { None } };
            let _ = app_poll.emit("clone-progress-stats", &stats);
            interval = (interval * 2).min(MAX_POLL_INTERVAL);
            next_scan = Instant::now() + interval;
        }
    });

    let line_emitter = app.clone();
    let result = run_svn_streaming_for_repository(
        app,
        path,
        &args,
        cli::TIMEOUT_WRITE,
        move |is_stderr, line| {
            if !is_stderr {
                let _ = line_emitter.emit("clone-progress-line", line);
            }
        },
    );

    running.store(false, Ordering::Relaxed);
    let _ = poller.join();

    let final_stats = CloneProgressStats { files: 0, size_mb: Some(dir_size(path) as f64 / (1024.0 * 1024.0)), speed_kbps: None };
    let _ = app.emit("clone-progress-stats", &final_stats);

    match result {
        Ok(output) => {
            let combined = if output.stderr.trim().is_empty() {
                output.stdout.clone()
            } else {
                format!("{}\n{}", output.stdout, output.stderr)
            };
            (output.success, combined)
        }
        Err(error) => (false, error.to_string()),
    }
}

fn build_checkout_result(success: bool, full_output: &str, path: &str) -> OperationResult {
    if success {
        let summary = parse_svn_update_output(full_output);
        let msg = if summary.total > 0 { format!("SVN checkout 完成（{} 项）", summary.total) } else { "SVN checkout 完成".to_string() };
        OperationResult { operation: "checkout".into(), vcs_type: "svn".into(), success: true, summary: msg, output: filter_svn_output(full_output), warning: None, missing_svn_cli: false }
    } else {
        try_cleanup_svn_workdir(path);
        OperationResult { operation: "checkout".into(), vcs_type: "svn".into(), success: false, summary: "SVN checkout 失败".to_string(), output: filter_svn_output(full_output), warning: Some(svn_failure_warning(full_output)), missing_svn_cli: is_missing_svn_cli_error(full_output) }
    }
}

// ── SVN Checkout (streaming) ──────────────────────────────────────────────

/// Recursively count total file sizes in a directory (excludes .svn metadata).
fn dir_size(path: &str) -> u64 {
    let mut budget = DIR_SCAN_ENTRY_BUDGET;
    dir_size_with_budget(path, &mut budget)
}

fn dir_size_with_budget(path: &str, budget: &mut usize) -> u64 {
    if *budget == 0 {
        return 0;
    }
    let mut total: u64 = 0;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.file_name().map_or(false, |n| n == ".svn") {
                continue;
            }
            if *budget == 0 {
                break;
            }
            *budget -= 1;
            if p.is_dir() {
                total += dir_size_with_budget(&p.to_string_lossy(), budget);
            } else if let Ok(meta) = p.metadata() {
                total += meta.len();
            }
        }
    }
    total
}

/// 建立 `.svn` 元数据（`--depth empty`），成功后仓库可立即出现在列表中。
/// 不做全量检出 —— 文件由后续 update 拉取。
pub fn svn_checkout_depth_empty(
    url: &str,
    path: &str,
    ignore_externals: bool,
) -> Result<(), String> {
    let mut args = vec![
        "checkout".to_string(),
        "--depth".to_string(),
        "empty".to_string(),
    ];
    if ignore_externals {
        args.push("--ignore-externals".to_string());
    }
    args.push(url.to_string());
    args.push(path.to_string());

    cli::run_svn(&args, cli::TIMEOUT_WRITE)
        .map_err(String::from)?
        .into_result()
        .map_err(String::from)
        .map(|_| ())
}

pub fn svn_checkout_streaming(
    app: &tauri::AppHandle,
    url: &str,
    path: &str,
    ignore_externals: bool,
) -> OperationResult {
    // Step 1: checkout --depth empty (instant — creates .svn metadata only)
    // Skip if .svn already exists (e.g., pre-created by clone_repository for early DB insert)
    let svn_dir = std::path::Path::new(path).join(".svn");
    if !svn_dir.exists() {
        let _ = app.emit("clone-progress-line", "── Step 1: 创建 .svn 元数据 ──");

        if let Err(error) = svn_checkout_depth_empty(url, path, ignore_externals) {
            let missing_svn_cli = is_missing_svn_cli_error(&error);
            return OperationResult {
                operation: "checkout".to_string(),
                vcs_type: "svn".to_string(),
                success: false,
                summary: "SVN checkout 初始化失败".to_string(),
                output: String::new(),
                warning: Some(svn_failure_warning(&error)),
                missing_svn_cli,
            };
        }

        // .svn metadata created — notify frontend so repo appears in list immediately
        let _ = app.emit("clone-repo-ready", path.to_string());
    }

    // Step 2: single-threaded svn update with real-time size polling
    let _ = app.emit("clone-progress-line", "── Step 2: 拉取仓库文件 ──");
    let (success, output) = run_single_update(app, path);
    return build_checkout_result(success, &output, path);
}

/// 尝试用 `svn cleanup` 修复工作副本，返回是否成功。
///
/// 刻意不删除 `.svn`。旧实现在 cleanup 失败时直接 `remove_dir_all(".svn")`，
/// 但 cleanup 失败绝大多数与元数据损坏无关：另一个 svn 进程持锁、网络断开、
/// svn.exe 不可用、认证失败都会让它失败。删掉元数据把一次瞬时冲突升级成
/// "必须全量重新 checkout"，用户侧看到的就是工作副本凭空失效。
pub fn try_cleanup_svn_workdir(path: &str) -> bool {
    let svn_dir = std::path::Path::new(path).join(".svn");
    if !svn_dir.exists() {
        return false;
    }
    run_svn_output(&svn_args(&["cleanup", path]), cli::TIMEOUT_READ).is_ok()
}

#[cfg(test)]
mod tests {
    #[test]
    fn literal_at_in_working_copy_targets() {
        assert!(super::svn_absolute_path(".", "a@").unwrap().ends_with("a@@"));
        assert!(super::svn_absolute_path(".", "notes.md").unwrap().ends_with("notes.md"));
    }
    use super::*;

    #[test]
    fn detects_work_copy_revision_without_remote_head() {
        let unique = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root =
            std::env::temp_dir().join(format!("gvmt-svn-metadata-{}-{unique}", std::process::id()));
        std::fs::create_dir_all(root.join(".svn")).unwrap();
        let connection = Connection::open(root.join(".svn").join("wc.db")).unwrap();
        connection.execute_batch("CREATE TABLE repository (id INTEGER, root TEXT);
            CREATE TABLE nodes (local_relpath TEXT, repos_id INTEGER, repos_path TEXT, op_depth INTEGER, revision INTEGER);
            INSERT INTO repository VALUES (1, 'https://example.invalid/svn');
            INSERT INTO nodes VALUES ('', 1, 'trunk', 0, 202);").unwrap();
        drop(connection);

        let metadata = detect_svn_metadata(root.to_str().unwrap(), &root).unwrap();
        assert_eq!(metadata.revision.as_deref(), Some("202"));
        assert_eq!(
            metadata.remote_url.as_deref(),
            Some("https://example.invalid/svn/trunk")
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    fn ignored(path: &str, rules: &str) -> bool {
        let patterns = parse_svnignore_patterns(rules);
        is_ignored_by_svnignore(path, &patterns)
    }

    #[test]
    fn keeps_short_lists_in_one_chunk() {
        let paths = vec!["a.txt".to_string(), "b.txt".to_string()];
        assert_eq!(chunk_arguments(paths).len(), 1);
    }

    #[test]
    fn splits_when_exceeding_command_line_budget() {
        // 每条约 10KB，24KB 预算下一次只装得下 2 条
        let paths = vec!["x".repeat(10_000); 5];
        let sizes: Vec<usize> = chunk_arguments(paths).iter().map(Vec::len).collect();
        assert_eq!(sizes, vec![2, 2, 1]);
    }

    #[test]
    fn never_drops_or_reorders_paths() {
        // 中文路径按字节计长，且单条就可能超预算 —— 不能被丢弃
        let paths = vec!["中文 路径/文件.txt".repeat(2_000); 3];
        let flattened: Vec<String> = chunk_arguments(paths.clone())
            .into_iter()
            .flatten()
            .collect();
        assert_eq!(flattened, paths);
    }

    #[test]
    fn empty_input_yields_no_chunks() {
        assert!(chunk_arguments(Vec::new()).is_empty());
    }

    #[test]
    fn non_slash_pattern_matches_file_name_at_any_depth() {
        assert!(ignored("app.pdb", "*.pdb"));
        assert!(ignored("bin/app.pdb", "*.pdb"));
        assert!(ignored("bin/obj/app.pdb", "*.pdb"));
        assert!(!ignored("bin/app.pdb.bak", "*.pdb"));
        assert!(!ignored("bin/pdb", "*.pdb"));
        assert!(!ignored("bin/app.txt", "*.pdb"));
    }

    #[test]
    fn slash_pattern_is_anchored_at_repository_root() {
        assert!(ignored("build/app.o", "build/*"));
        assert!(!ignored("src/build/app.o", "build/*"));
        assert!(!ignored("build/sub/app.o", "build/*"));
        assert!(!ignored("build", "build/*"));
    }

    #[test]
    fn question_mark_matches_one_character_including_cjk() {
        assert!(ignored("中文.txt", "?文.txt"));
        assert!(ignored("dir/中文.txt", "?文.txt"));
        assert!(ignored("中文.txt", "??.txt"));
        assert!(ignored("build/中.txt", "build/?.txt"));
        assert!(!ignored("中.txt", "??.txt"));
        assert!(!ignored("中X文.txt", "?文.txt"));
        assert!(!ignored("中文.txt", "?.txt"));
        assert!(ignored("a.txt", "?.txt"));
        assert!(!ignored(".txt", "?.txt"));
    }

    #[test]
    fn question_mark_never_matches_a_byte_fragment() {
        // 中是 3 字节，但 ? 只吃一个字符
        assert!(ignored("中.txt", "?.txt"));
        assert!(!ignored("中文.txt", "?.txt"));
    }

    #[test]
    fn trailing_slash_pattern_matches_directory_and_descendants() {
        assert!(ignored("build", "build/"));
        assert!(ignored("build/", "build/"));
        assert!(ignored("build/app.o", "build/"));
        assert!(ignored("build/sub/deep/app.o", "build/"));
        assert!(!ignored("buildx", "build/"));
        assert!(!ignored("buildx/app.o", "build/"));
        assert!(!ignored("x/build/app.o", "build/"));
    }

    #[test]
    fn trailing_slash_pattern_is_compared_literally() {
        // 尾斜杠模式走前缀分支，其中的通配符不生效
        assert!(ignored("build*/app.o", "build*/"));
        assert!(!ignored("build/app.o", "build*/"));
    }

    #[test]
    fn exact_pattern_matches_whole_path_or_trailing_name() {
        assert!(ignored("main.rs", "main.rs"));
        assert!(ignored("src/main.rs", "main.rs"));
        assert!(ignored("src/main.rs", "src/main.rs"));
        assert!(ignored("a/src/main.rs", "src/main.rs"));
        assert!(!ignored("src/xmain.rs", "main.rs"));
        assert!(!ignored("src/main.rsx", "main.rs"));
        assert!(!ignored("src/main.rs", "src/main"));
    }

    #[test]
    fn comments_blank_lines_and_whitespace_are_ignored() {
        let rules = "# 生成产物\n\n  *.pdb  \n\t\n#*.log\n";
        assert!(ignored("bin/app.pdb", rules));
        assert!(!ignored("bin/app.log", rules));
        assert!(!ignored("bin/app.txt", rules));
        assert!(!ignored("bin/app.pdb", ""));
    }

    #[test]
    fn inline_comment_text_is_part_of_the_pattern() {
        // 只有整行以 # 开头才算注释，行尾注释是模式的一部分
        assert!(!ignored("app.pdb", "*.pdb # 忽略调试符号"));
    }

    #[test]
    fn matching_is_case_sensitive() {
        assert!(ignored("app.pdb", "*.pdb"));
        assert!(!ignored("APP.PDB", "*.pdb"));
        assert!(!ignored("app.PDB", "*.pdb"));
        assert!(!ignored("app.pdb", "*.PDB"));
    }

    #[test]
    fn windows_separators_are_normalized() {
        assert!(ignored("bin\\app.pdb", "*.pdb"));
        assert!(ignored("bin\\sub\\app.pdb", "bin/sub/*"));
        assert!(ignored("build\\out", "build/"));
    }

    #[test]
    fn star_never_crosses_a_path_separator() {
        assert!(ignored("axxb", "a*b"));
        assert!(ignored("deep/nested/aXb", "a*b"));
        assert!(!ignored("a/b", "a*b"));
        assert!(!ignored("deep/a/xb", "a*xb"));
    }

    #[test]
    fn multiple_patterns_match_when_any_rule_hits() {
        let rules = "*.log\nbuild/\nREADME.md\n";
        assert!(ignored("logs/app.log", rules));
        assert!(ignored("build/x.txt", rules));
        assert!(ignored("docs/README.md", rules));
        assert!(!ignored("src/main.rs", rules));
    }

    #[test]
    fn single_star_pattern_matches_every_path() {
        assert!(ignored("a/b/c.txt", "*"));
        assert!(ignored("中文.txt", "*"));
        assert!(ignored("", "*"));
    }

    #[test]
    fn preserves_legacy_edge_cases() {
        // 文本中的字面 * 会被模式里的 * 按相等先行消费，之后不再作为通配符生效
        assert!(ignored("a*", "a*"));
        assert!(!ignored("a*b", "a*"));
        // 尾部连续的 / 与单个 / 等价
        assert!(ignored("build/x", "build//"));
        // 前导 / 的模式按路径切段，相对路径永远匹配不上
        assert!(!ignored("build/x", "/build/*"));
    }
}
