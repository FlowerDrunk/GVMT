use std::{
    collections::HashMap,
    sync::{Mutex, MutexGuard, OnceLock},
};

/// 每个工作副本一把锁。
///
/// 用 `std::sync::Mutex` 而非异步锁：所有 svn 命令都跑在 `spawn_blocking`
/// 线程里，阻塞一个阻塞池线程是它存在的意义，而异步锁会强迫锁跨越
/// `run_blocking` 的同步闭包边界。
///
/// 锁对象刻意 `Box::leak`：仓库数量是个位到几十的量级，而移除条目会在
/// "最后一个持有者释放"与"新调用者获取"之间产生竞态，让两个调用者拿到
/// 不同的锁实例，互斥直接失效 —— 泄漏几十字节换正确性。
static WORK_COPY_LOCKS: OnceLock<Mutex<HashMap<String, &'static Mutex<()>>>> = OnceLock::new();

fn work_copy_locks() -> &'static Mutex<HashMap<String, &'static Mutex<()>>> {
    WORK_COPY_LOCKS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn lock_for(path: &str) -> &'static Mutex<()> {
    let key = normalize_key(path);
    let mut locks = work_copy_locks()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    *locks
        .entry(key)
        .or_insert_with(|| Box::leak(Box::new(Mutex::new(()))))
}

/// 阻塞取得工作副本的独占权，直到返回的 guard 被丢弃。用于写操作。
///
/// SVN 的工作副本是单写者模型：旧实现没有任何互斥，默认 12 秒的状态轮询
/// 会与用户的 update / commit 正面相撞，`E155004` 在那套模型下是必然事件。
pub fn lock_work_copy(path: &str) -> MutexGuard<'static, ()> {
    lock_for(path)
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// 非阻塞尝试，用于读操作。返回 `None` 表示该工作副本上已有 svn 操作在跑 ——
/// 调用方应当直接跳过本轮（轮询）或提示稍后重试，而不是排队等待，
/// 否则一次长更新会让轮询线程堆积。
pub fn try_lock_work_copy(path: &str) -> Option<MutexGuard<'static, ()>> {
    lock_for(path).try_lock().ok()
}

/// Windows 路径大小写不敏感，`D:\Repo` 与 `d:\repo` 必须映射到同一把锁；
/// 同时统一分隔符，避免 `D:/Repo` 与 `D:\Repo` 各拿一把锁。
fn normalize_key(path: &str) -> String {
    let trimmed = path.trim_end_matches(|character| character == '\\' || character == '/');
    if cfg!(windows) {
        trimmed.replace('/', "\\").to_lowercase()
    } else {
        trimmed.to_string()
    }
}

static RUNNING_PROCESSES: OnceLock<Mutex<HashMap<i64, u32>>> = OnceLock::new();

fn running_processes() -> &'static Mutex<HashMap<i64, u32>> {
    RUNNING_PROCESSES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 登记某仓库当前正在运行的 svn 进程，供取消操作定点终止。
pub fn set_repository_process(repository_id: i64, pid: u32) {
    running_processes()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(repository_id, pid);
}

pub fn clear_repository_process(repository_id: i64) {
    running_processes()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&repository_id);
}

/// 终止该仓库当前运行的 svn 进程树。返回是否确实杀掉了进程。
pub fn kill_repository_process(repository_id: i64) -> bool {
    let pid = running_processes()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .remove(&repository_id);
    match pid {
        Some(pid) => {
            kill_process_tree(pid);
            true
        }
        None => false,
    }
}

/// 终止所有已登记的 svn 进程树。返回是否至少杀到一个。
pub fn kill_all_repository_processes() -> bool {
    let pids: Vec<u32> = {
        let mut processes = running_processes()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let pids: Vec<u32> = processes.values().copied().collect();
        processes.clear();
        pids
    };
    for pid in &pids {
        kill_process_tree(*pid);
    }
    !pids.is_empty()
}

/// 连同子进程一起结束，避免 svn 派生的外部程序残留。
pub fn kill_process_tree(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid.to_string()])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
    #[cfg(not(windows))]
    {
        unsafe {
            libc::kill(pid as i32, libc::SIGKILL);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_separators_and_case() {
        assert_eq!(
            normalize_key("D:\\Work\\Repo\\"),
            normalize_key("D:/Work/Repo")
        );
        if cfg!(windows) {
            assert_eq!(normalize_key("d:\\work\\repo"), normalize_key("D:\\Work\\Repo"));
        }
    }

    #[test]
    fn same_path_maps_to_same_lock() {
        let first = lock_for("D:\\Work\\Repo");
        let second = lock_for("d:/work/repo/");
        assert!(std::ptr::eq(first, second));
    }

    #[test]
    fn try_lock_reports_contention() {
        let path = "D:\\Work\\Contended";
        let held = try_lock_work_copy(path).expect("首次获取应当成功");
        assert!(try_lock_work_copy(path).is_none(), "持锁期间不应再次获取到");
        drop(held);
        assert!(try_lock_work_copy(path).is_some(), "释放后应可再次获取");
    }

    #[test]
    fn process_registry_is_per_repository() {
        set_repository_process(1, 111);
        set_repository_process(2, 222);
        // 两个仓库互不覆盖 —— 旧实现只有一个全局槽位
        assert_eq!(
            *running_processes().lock().unwrap().get(&1).unwrap(),
            111
        );
        assert_eq!(
            *running_processes().lock().unwrap().get(&2).unwrap(),
            222
        );
        clear_repository_process(1);
        assert!(!kill_repository_process(1), "已注销的仓库不应再杀到进程");
    }
}
