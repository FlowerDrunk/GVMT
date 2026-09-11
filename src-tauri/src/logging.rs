use std::{
    io::Write,
    sync::{Arc, Mutex},
};

use tauri::Manager;

#[derive(Clone)]
struct LogFile(Arc<Mutex<std::fs::File>>);

impl Write for LogFile {
    fn write(&mut self, buffer: &[u8]) -> std::io::Result<usize> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .write(buffer)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .flush()
    }
}

/// 把后端日志写到应用日志目录。
///
/// 在此之前 SVN 失效时没有任何现场可查：只有状态栏里的一行字，
/// 外加用户主动上报的操作历史。svn 调用的 argv、退出码、耗时、
/// 错误码现在都会落到 `gvmt.log`。
pub fn init(app: &tauri::AppHandle) {
    let directory = app
        .path()
        .app_log_dir()
        .unwrap_or_else(|_| std::env::temp_dir());

    if std::fs::create_dir_all(&directory).is_err() {
        return;
    }

    let Ok(file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(directory.join("gvmt.log"))
    else {
        return;
    };

    let writer = LogFile(Arc::new(Mutex::new(file)));
    // 默认只开本 crate 的 debug 级；排查时可用 RUST_LOG=debug 覆盖
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("gvmt_lib=debug"));

    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(move || writer.clone())
        .with_ansi(false)
        .try_init();
}
