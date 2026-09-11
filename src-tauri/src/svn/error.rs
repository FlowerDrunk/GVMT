use std::fmt;

/// SVN 错误的机器可判定分类。
///
/// 只依据 svn 的错误码（`E` + 6 位数字）判定。错误码是协议级常量，恒为 ASCII，
/// 不随系统 locale 变化；而按英文/中文散文匹配在本地化输出下会静默失效
/// （旧实现正是如此：中文 Windows 上 `is_svn_locked_error` 之外的分类大多落空）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SvnErrorKind {
    /// 找不到 svn 可执行文件
    MissingCli,
    /// 工作副本被锁定，通常有另一个 svn 进程正在操作
    Locked,
    /// 目标已过期，需要先 update
    OutOfDate,
    /// 树冲突
    TreeConflict,
    /// 工作副本格式过旧，需要 `svn upgrade`
    NeedsUpgrade,
    /// 目标不是工作副本
    NotWorkingCopy,
    /// 版本库中不存在该节点
    PathNotFound,
    /// 需要认证
    AuthRequired,
    /// 服务器证书不受信任
    SslUntrusted,
    /// 超时被杀
    Timeout,
    /// 被用户取消
    Cancelled,
    Other,
}

/// 调用方可直接执行的动作。用户可见文案由前端 i18n 负责，此处不产生散文。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SvnAdvice {
    InstallCli,
    WaitForOtherOperation,
    UpdateThenRetry,
    ResolveConflict,
    RunUpgrade,
    ProvideCredentials,
    TrustCertificate,
    RetryLater,
}

impl SvnErrorKind {
    pub fn advice(self) -> SvnAdvice {
        match self {
            SvnErrorKind::MissingCli => SvnAdvice::InstallCli,
            SvnErrorKind::Locked => SvnAdvice::WaitForOtherOperation,
            SvnErrorKind::OutOfDate => SvnAdvice::UpdateThenRetry,
            SvnErrorKind::TreeConflict => SvnAdvice::ResolveConflict,
            SvnErrorKind::NeedsUpgrade => SvnAdvice::RunUpgrade,
            SvnErrorKind::AuthRequired => SvnAdvice::ProvideCredentials,
            SvnErrorKind::SslUntrusted => SvnAdvice::TrustCertificate,
            _ => SvnAdvice::RetryLater,
        }
    }
}

#[derive(Debug, Clone)]
pub struct SvnError {
    pub kind: SvnErrorKind,
    /// 触发分类的错误码，例如 `E155004`
    pub code: Option<String>,
    pub message: String,
}

impl SvnError {
    pub fn new(kind: SvnErrorKind, code: Option<String>, message: impl Into<String>) -> Self {
        Self { kind, code, message: message.into() }
    }

    pub fn other(message: impl Into<String>) -> Self {
        Self::new(SvnErrorKind::Other, None, message)
    }

    pub fn missing_cli(message: impl Into<String>) -> Self {
        Self::new(SvnErrorKind::MissingCli, None, message)
    }

    pub fn timeout(operation: &str, seconds: u64) -> Self {
        Self::new(
            SvnErrorKind::Timeout,
            None,
            format!("svn {operation} 超过 {seconds} 秒未返回，已终止进程"),
        )
    }

    /// 从一个包含 svn 诊断信息的文本块中分类。
    ///
    /// 取**首个**可识别的错误码：svn 把根因放在第一条 `svn: E……` 上，
    /// 后续往往是级联信息。全部无法识别时归为 `Other` 并保留原文。
    pub fn classify(text: &str) -> Self {
        match extract_error_code(text) {
            Some(code) => Self::new(kind_for_code(code), Some(code.to_string()), text.trim().to_string()),
            None => Self::other(text.trim().to_string()),
        }
    }

    pub fn is_missing_cli(&self) -> bool {
        self.kind == SvnErrorKind::MissingCli
    }

    pub fn is_locked(&self) -> bool {
        self.kind == SvnErrorKind::Locked
    }
}

impl fmt::Display for SvnError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl From<SvnError> for String {
    fn from(error: SvnError) -> String {
        error.message
    }
}

/// 扫描首个形如 `E` + 6 位数字的错误码。
///
/// 要求前后都不是 ASCII 字母数字，避免在 `E1550041`、`SVNE155004` 这类长串中误匹配。
/// `E`(0x45) 不可能出现在 UTF-8 多字节序列内部，因此按字节扫描得到的偏移一定是字符边界。
fn extract_error_code(text: &str) -> Option<&str> {
    let bytes = text.as_bytes();
    if bytes.len() < 7 {
        return None;
    }
    for i in 0..=bytes.len() - 7 {
        if bytes[i] != b'E' {
            continue;
        }
        if i > 0 {
            let before = bytes[i - 1];
            if before.is_ascii_alphanumeric() || before == b'_' {
                continue;
            }
        }
        if !bytes[i + 1..i + 7].iter().all(u8::is_ascii_digit) {
            continue;
        }
        if bytes
            .get(i + 7)
            .is_some_and(|after| after.is_ascii_alphanumeric() || *after == b'_')
        {
            continue;
        }
        return Some(&text[i..i + 7]);
    }
    None
}

fn kind_for_code(code: &str) -> SvnErrorKind {
    match code {
        // E155004 工作副本被锁；E155037 上一个操作未完成；E200033 SQLite 层写锁冲突
        "E155004" | "E155037" | "E200033" => SvnErrorKind::Locked,
        "E155011" => SvnErrorKind::OutOfDate,
        "E155015" | "E155017" | "E155023" | "E155024" => SvnErrorKind::TreeConflict,
        // 工作副本格式过旧。旧实现把它归进树冲突，给出的 cleanup/强制更新建议全都无效。
        "E155036" => SvnErrorKind::NeedsUpgrade,
        "E155007" => SvnErrorKind::NotWorkingCopy,
        "E155010" => SvnErrorKind::PathNotFound,
        "E170001" => SvnErrorKind::AuthRequired,
        "E230001" | "E230002" => SvnErrorKind::SslUntrusted,
        _ => SvnErrorKind::Other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_code_from_english_output() {
        let text = "svn: E155004: Run 'svn cleanup' to remove locks";
        assert_eq!(extract_error_code(text), Some("E155004"));
    }

    #[test]
    fn extracts_code_from_chinese_output() {
        // 本地化输出下散文完全不可用，错误码仍然可靠
        let text = "svn: E155004: 请执行“svn cleanup”以删除锁定";
        assert_eq!(extract_error_code(text), Some("E155004"));
    }

    #[test]
    fn ignores_longer_tokens() {
        assert_eq!(extract_error_code("SE1550041"), None);
        assert_eq!(extract_error_code("E1550041"), None);
    }

    #[test]
    fn classifies_upgrade_separately_from_tree_conflict() {
        let error = SvnError::classify("svn: E155036: The working copy is too old");
        assert_eq!(error.kind, SvnErrorKind::NeedsUpgrade);
        assert_eq!(error.kind.advice(), SvnAdvice::RunUpgrade);
    }

    #[test]
    fn falls_back_to_other_without_code() {
        let error = SvnError::classify("网络连接已断开");
        assert_eq!(error.kind, SvnErrorKind::Other);
        assert_eq!(error.message, "网络连接已断开");
    }
}
