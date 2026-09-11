use std::{
    io::Read,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{Arc, OnceLock},
    thread,
    time::{Duration, Instant},
};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use wait_timeout::ChildExt;

use super::error::SvnError;
use crate::command_exec::decode_command_output;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const SVN_BINARY: &str = if cfg!(windows) { "svn.exe" } else { "svn" };

/// 只读本地命令（status / diff / info）的默认上限。
pub const TIMEOUT_READ: Duration = Duration::from_secs(60);
/// 可能走网络的写命令（update / commit / checkout）的默认上限。
pub const TIMEOUT_WRITE: Duration = Duration::from_secs(30 * 60);

static SVN_EXE: OnceLock<Result<PathBuf, String>> = OnceLock::new();

/// 解析 svn 可执行文件路径，整个进程只做一次。
///
/// 旧实现每次调用都重新探测：两次 `reg query` 子进程外加若干文件存在性检查。
/// 在"每个文件一次 svn 调用"的路径上（提交前 add、更新前 revert）这是纯固定开销。
pub fn svn_exe() -> Result<&'static PathBuf, SvnError> {
    SVN_EXE
        .get_or_init(resolve_svn_exe)
        .as_ref()
        .map_err(|message| SvnError::missing_cli(message.clone()))
}

fn resolve_svn_exe() -> Result<PathBuf, String> {
    if let Some(explicit) = std::env::var_os("GVMT_SVN_EXE") {
        let path = PathBuf::from(explicit);
        return if path.is_file() {
            Ok(path)
        } else {
            Err(format!("GVMT_SVN_EXE 指向的文件不存在：{}", path.display()))
        };
    }

    for candidate in install_candidates() {
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    if let Some(found) = find_in_path(SVN_BINARY) {
        return Ok(found);
    }

    Err(format!(
        "未找到 {SVN_BINARY}。请安装 Subversion 命令行客户端，或设置环境变量 GVMT_SVN_EXE 指向可执行文件"
    ))
}

fn find_in_path(binary: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|directory| directory.join(binary))
        .find(|candidate| candidate.is_file())
}

fn install_candidates() -> Vec<PathBuf> {
    #[cfg(not(windows))]
    {
        Vec::new()
    }

    #[cfg(windows)]
    {
        let mut candidates: Vec<PathBuf> = Vec::new();

        // TortoiseSVN 允许自定义安装目录（例如 D:\software\SVN），
        // 注册表里的 Directory 是唯一能覆盖这种情况的来源。
        for key in [
            "HKLM\\SOFTWARE\\TortoiseSVN",
            "HKLM\\SOFTWARE\\WOW6432Node\\TortoiseSVN",
        ] {
            if let Some(directory) = registry_value(key, "Directory") {
                candidates.push(PathBuf::from(directory).join("bin").join(SVN_BINARY));
            }
        }

        for root in ["C:\\Program Files", "C:\\Program Files (x86)"] {
            for product in ["TortoiseSVN", "SlikSvn", "VisualSVN"] {
                candidates.push(
                    PathBuf::from(root)
                        .join(product)
                        .join("bin")
                        .join(SVN_BINARY),
                );
            }
        }

        candidates
    }
}

#[cfg(windows)]
fn registry_value(key: &str, value: &str) -> Option<String> {
    let output = Command::new("reg")
        .args(["query", key, "/v", value])
        .stdin(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let stdout = decode_command_output(&output.stdout);
    stdout.lines().find_map(|line| {
        let trimmed = line.trim();
        if !trimmed.starts_with(value) {
            return None;
        }
        trimmed
            .split_once("REG_SZ")
            .map(|(_, path)| path.trim().to_string())
            .filter(|path| !path.is_empty())
    })
}

#[derive(Debug, Clone)]
pub struct SvnOutput {
    pub operation: String,
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

impl SvnOutput {
    /// 失败时的诊断文本：stderr 优先，其次 stdout。错误分类从这里取错误码。
    pub fn diagnostic(&self) -> String {
        let stderr = self.stderr.trim();
        if !stderr.is_empty() {
            return stderr.to_string();
        }
        let stdout = self.stdout.trim();
        if !stdout.is_empty() {
            return stdout.to_string();
        }
        format!("svn {} 失败且没有任何输出", self.operation)
    }

    /// 失败时转成已分类的错误，成功时原样返回。
    pub fn into_result(self) -> Result<SvnOutput, SvnError> {
        if self.success {
            Ok(self)
        } else {
            Err(SvnError::classify(&self.diagnostic()))
        }
    }
}

/// 跑一条 svn 命令，不关心流式输出。
pub fn run_svn(args: &[String], timeout: Duration) -> Result<SvnOutput, SvnError> {
    run_impl(args, timeout, None, |_, _| {})
}

/// 跑一条 svn 命令，逐行回调输出。
///
/// `on_line` 收到 `(is_stderr, line)`；它在两个独立读取线程里被调用，
/// 因此必须 `Send + Sync`。回调按字节流切行后才解码，
/// 中文 Windows 上 svn 以 GBK 输出时不会再整行丢失（旧实现用 `BufReader::lines()`
/// 要求每行都是合法 UTF-8，遇到 GBK 就丢弃整行）。
pub fn run_svn_streaming<F>(
    args: &[String],
    timeout: Duration,
    on_line: F,
) -> Result<SvnOutput, SvnError>
where
    F: Fn(bool, &str) + Send + Sync + 'static,
{
    run_impl(args, timeout, None, on_line)
}

/// 带取消登记的变体：运行期间把子进程登记在该仓库名下，供取消命令定点终止。
///
/// 旧实现只有一个全局槽位，多个仓库并发操作时互相覆盖，
/// 取消要么杀错进程要么杀不到。
pub fn run_svn_cancellable<F>(
    repository_id: i64,
    args: &[String],
    timeout: Duration,
    on_line: F,
) -> Result<SvnOutput, SvnError>
where
    F: Fn(bool, &str) + Send + Sync + 'static,
{
    run_impl(args, timeout, Some(repository_id), on_line)
}

fn run_impl<F>(
    args: &[String],
    timeout: Duration,
    repository_id: Option<i64>,
    on_line: F,
) -> Result<SvnOutput, SvnError>
where
    F: Fn(bool, &str) + Send + Sync + 'static,
{
    let exe = svn_exe()?;
    let full_args = with_defaults(args);
    let operation = full_args.first().cloned().unwrap_or_default();

    tracing::debug!(args = ?full_args, "执行 svn 命令");

    let mut child = base_command(exe, &full_args)
        .spawn()
        .map_err(|error| spawn_error(&operation, error))?;

    let _registration = ProcessRegistration::new(repository_id, child.id());

    let on_line = Arc::new(on_line);
    let stdout_handle = child
        .stdout
        .take()
        .map(|pipe| spawn_line_reader(pipe, false, Arc::clone(&on_line)));
    let stderr_handle = child
        .stderr
        .take()
        .map(|pipe| spawn_line_reader(pipe, true, Arc::clone(&on_line)));

    let started = Instant::now();
    let status = match child.wait_timeout(timeout) {
        Ok(Some(status)) => status,
        Ok(None) => {
            // 超时。先杀进程树（svn 可能派生了外部进程），管道随之关闭，读取线程自然结束。
            kill_tree(&mut child);
            let _ = join_reader(stdout_handle);
            let _ = join_reader(stderr_handle);
            tracing::warn!(
                operation = %operation,
                elapsed_ms = started.elapsed().as_millis() as u64,
                "svn 命令超时，已终止进程树",
            );
            return Err(SvnError::timeout(&operation, timeout.as_secs()));
        }
        Err(error) => {
            kill_tree(&mut child);
            let _ = join_reader(stdout_handle);
            let _ = join_reader(stderr_handle);
            return Err(SvnError::other(format!(
                "等待 svn {operation} 结束时失败: {error}"
            )));
        }
    };

    let output = SvnOutput {
        operation: operation.clone(),
        success: status.success(),
        stdout: join_reader(stdout_handle).unwrap_or_default(),
        stderr: join_reader(stderr_handle).unwrap_or_default(),
    };

    tracing::debug!(
        operation = %operation,
        success = output.success,
        elapsed_ms = started.elapsed().as_millis() as u64,
        "svn 命令结束",
    );

    Ok(output)
}

fn base_command(exe: &std::path::Path, args: &[String]) -> Command {
    let mut command = Command::new(exe);
    command
        .args(args)
        // stdin 置空：svn 想弹认证提示时会立刻拿到 EOF 而失败，
        // 而不是在无人应答的对话框上挂死。
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // 刻意不设 LANG / LC_ALL。Windows 上 svn.exe 经 CRT 的 setlocale 读取它们，
    // 置为 C 会按 ASCII 转换输出，从而损坏中文路径；而本模块的解析
    // 已经改用 --xml 与 E 错误码，不依赖英文文案。
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

/// 在子命令后补上 `--non-interactive`（已存在则不重复添加）。
///
/// 全局选项在 svn 里与子命令参数可混排，插在子命令正后方最稳。
fn with_defaults(args: &[String]) -> Vec<String> {
    let mut full = Vec::with_capacity(args.len() + 1);
    let Some((subcommand, rest)) = args.split_first() else {
        return full;
    };
    // `--version` 之类以选项打头的调用没有子命令可言，不插
    if subcommand.starts_with('-') {
        return args.to_vec();
    }

    full.push(subcommand.clone());
    if !args.iter().any(|arg| arg == "--non-interactive") {
        full.push("--non-interactive".to_string());
    }
    full.extend_from_slice(rest);
    full
}

fn spawn_line_reader<R, F>(
    mut reader: R,
    is_stderr: bool,
    on_line: Arc<F>,
) -> thread::JoinHandle<String>
where
    R: Read + Send + 'static,
    F: Fn(bool, &str) + Send + Sync + 'static,
{
    thread::spawn(move || {
        let mut collected: Vec<u8> = Vec::new();
        let mut pending: Vec<u8> = Vec::new();
        let mut chunk = [0u8; 8192];

        loop {
            match reader.read(&mut chunk) {
                Ok(0) => break,
                Ok(read) => {
                    collected.extend_from_slice(&chunk[..read]);
                    pending.extend_from_slice(&chunk[..read]);
                    // 按字节切行是安全的：GBK 的续字节范围是 0x40..=0xFE（不含 0x0A），
                    // 以 b'\n' 为界不会切断多字节字符。
                    while let Some(position) = pending.iter().position(|byte| *byte == b'\n') {
                        let line: Vec<u8> = pending.drain(..=position).collect();
                        on_line(is_stderr, trim_line(&decode_command_output(&line)));
                    }
                }
                Err(_) => break,
            }
        }

        if !pending.is_empty() {
            on_line(is_stderr, trim_line(&decode_command_output(&pending)));
        }

        decode_command_output(&collected)
    })
}

fn join_reader(handle: Option<thread::JoinHandle<String>>) -> Option<String> {
    handle.and_then(|handle| handle.join().ok())
}

fn trim_line(text: &str) -> &str {
    text.trim_end_matches(|character| character == '\r' || character == '\n')
}

fn kill_tree(child: &mut Child) {
    super::lock::kill_process_tree(child.id());
    let _ = child.wait();
}

/// 运行期间把子进程登记到仓库名下，任何退出路径都会自动注销。
struct ProcessRegistration {
    repository_id: Option<i64>,
}

impl ProcessRegistration {
    fn new(repository_id: Option<i64>, pid: u32) -> Self {
        if let Some(id) = repository_id {
            super::lock::set_repository_process(id, pid);
        }
        Self { repository_id }
    }
}

impl Drop for ProcessRegistration {
    fn drop(&mut self) {
        if let Some(id) = self.repository_id {
            super::lock::clear_repository_process(id);
        }
    }
}

fn spawn_error(operation: &str, error: std::io::Error) -> SvnError {
    if error.kind() == std::io::ErrorKind::NotFound {
        SvnError::missing_cli(format!("未找到 svn 命令行客户端（执行 {operation} 时）"))
    } else {
        SvnError::other(format!("启动 svn {operation} 失败: {error}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    #[test]
    fn injects_non_interactive_after_subcommand() {
        assert_eq!(
            with_defaults(&args(&["status", "--xml", "C:\\repo"])),
            args(&["status", "--non-interactive", "--xml", "C:\\repo"])
        );
    }

    #[test]
    fn does_not_duplicate_non_interactive() {
        let input = args(&["commit", "--non-interactive", "-m", "msg"]);
        assert_eq!(with_defaults(&input), input);
    }

    #[test]
    fn leaves_option_first_invocations_alone() {
        let input = args(&["--version"]);
        assert_eq!(with_defaults(&input), input);
    }
}
