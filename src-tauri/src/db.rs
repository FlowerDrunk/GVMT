use crate::models::{CommitHook, CommitHookInput, OperationLog, QualityScript, QualityScriptInput, Repository};
use rusqlite::{params, Connection, OptionalExtension};
use std::sync::OnceLock;
use std::{env, fs, path::PathBuf};
use tauri::Manager;

pub fn database_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    Ok(directory.join("gvmt.sqlite"))
}

pub fn database_path_fallback() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(appdata) = env::var("APPDATA") {
            return PathBuf::from(appdata)
                .join("com.flowerdrunk.gvmt")
                .join("gvmt.sqlite");
        }
    }
    #[cfg(not(windows))]
    {
        if let Ok(home) = env::var("HOME") {
            return PathBuf::from(home)
                .join(".local/share/com.flowerdrunk.gvmt")
                .join("gvmt.sqlite");
        }
    }
    PathBuf::from("gvmt.sqlite")
}

/// 已完成建表与路径规范化的数据库文件。每进程对同一个库只做一次，
/// 后续 open_database 只打开连接 —— 建表 DDL 与全表扫描在每次命令调用里都是纯开销。
static INITIALIZED_DATABASE: OnceLock<PathBuf> = OnceLock::new();

pub fn open_database(app: &tauri::AppHandle) -> Result<Connection, String> {
    let db_path = database_path(app)?;
    let connection = Connection::open(&db_path).map_err(|error| error.to_string())?;

    if INITIALIZED_DATABASE.get() != Some(&db_path) {
        initialize_database(&connection)?;
        normalize_repository_paths(&connection)?;
        let _ = INITIALIZED_DATABASE.set(db_path);
    }

    Ok(connection)
}

pub fn initialize_database(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "CREATE TABLE IF NOT EXISTS repositories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                path TEXT NOT NULL UNIQUE,
                vcs_type TEXT NOT NULL,
                remote_url TEXT,
                branch_or_revision TEXT,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS operation_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                repository_id INTEGER,
                operation TEXT NOT NULL,
                vcs_type TEXT NOT NULL,
                success INTEGER NOT NULL,
                summary TEXT NOT NULL,
                output TEXT NOT NULL DEFAULT '',
                warning TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS commit_hooks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                repository_id INTEGER NOT NULL,
                hook_type TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                shell TEXT NOT NULL DEFAULT 'cmd',
                script TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(repository_id, hook_type)
            );
            CREATE TABLE IF NOT EXISTS quality_scripts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                repository_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                shell TEXT NOT NULL DEFAULT 'cmd',
                script TEXT NOT NULL DEFAULT '',
                last_status TEXT,
                last_duration_ms INTEGER,
                last_output TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );",
        )
        .map_err(|error| error.to_string())?;

    // Migration: add notes column if upgrading from older schema
    connection
        .execute_batch(
            "ALTER TABLE repositories ADD COLUMN notes TEXT NOT NULL DEFAULT '';",
        )
        .ok(); // Ignore error if column already exists

    // Migration: add tags column
    connection
        .execute_batch(
            "ALTER TABLE repositories ADD COLUMN tags TEXT NOT NULL DEFAULT '';",
        )
        .ok();

    Ok(())
}

pub fn normalize_repository_paths(connection: &Connection) -> Result<(), String> {
    let rows = {
        let mut statement = connection
            .prepare("SELECT id, path FROM repositories")
            .map_err(|error| error.to_string())?;

        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        rows
    };

    for (id, path) in rows {
        let normalized_path = strip_windows_extended_path_prefix(&path);
        if normalized_path == path {
            continue;
        }

        let updated = connection
            .execute(
                "UPDATE OR IGNORE repositories
                 SET path = ?1, updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?2",
                params![normalized_path, id],
            )
            .map_err(|error| error.to_string())?;

        if updated == 0 {
            connection
                .execute("DELETE FROM repositories WHERE id = ?1", params![id])
                .map_err(|error| error.to_string())?;
        }
    }

    Ok(())
}

pub fn find_repository_by_id(
    connection: &Connection,
    id: i64,
) -> Result<Option<Repository>, String> {
    connection
        .query_row(
            "SELECT id, name, path, vcs_type, remote_url, branch_or_revision, notes, tags, created_at, updated_at
             FROM repositories
             WHERE id = ?1",
            params![id],
            |row| {
                Ok(Repository {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    path: row.get(2)?,
                    vcs_type: row.get(3)?,
                    remote_url: row.get(4)?,
                    branch_or_revision: row.get(5)?,
                    notes: row.get(6)?,
                    tags: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                    path_exists: true,
                })
            },
        )
        .optional()
        .map_err(|error| error.to_string())
        .map(|opt| opt.map(Repository::with_path_check))
}

pub fn find_repository_by_path(
    connection: &Connection,
    path: &str,
) -> Result<Option<Repository>, String> {
    connection
        .query_row(
            "SELECT id, name, path, vcs_type, remote_url, branch_or_revision, notes, tags, created_at, updated_at
             FROM repositories
             WHERE path = ?1",
            params![path],
            |row| {
                Ok(Repository {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    path: row.get(2)?,
                    vcs_type: row.get(3)?,
                    remote_url: row.get(4)?,
                    branch_or_revision: row.get(5)?,
                    notes: row.get(6)?,
                    tags: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                    path_exists: true,
                })
            },
        )
        .optional()
        .map_err(|error| error.to_string())
        .map(|opt| opt.map(Repository::with_path_check))
}

pub fn normalize_existing_path(path: String) -> Result<PathBuf, String> {
    let candidate = PathBuf::from(path.trim());
    if !candidate.exists() {
        return Err("路径不存在".to_string());
    }
    candidate.canonicalize().map_err(|error| error.to_string())
}

pub fn path_to_display_string(path: &std::path::Path) -> Result<String, String> {
    let value = path
        .to_str()
        .ok_or_else(|| "路径包含无法处理的字符".to_string())?;
    Ok(strip_windows_extended_path_prefix(value))
}

pub fn strip_windows_extended_path_prefix(path: &str) -> String {
    const EXTENDED_PREFIX: &str = "\\\\?\\";
    const EXTENDED_UNC_PREFIX: &str = "\\\\?\\UNC\\";

    if let Some(rest) = path.strip_prefix(EXTENDED_UNC_PREFIX) {
        format!("\\\\{rest}")
    } else if let Some(rest) = path.strip_prefix(EXTENDED_PREFIX) {
        rest.to_string()
    } else {
        path.to_string()
    }
}

// ── Operation Logs ──────────────────────────────────────────────────────────

pub fn insert_operation_log(
    connection: &Connection,
    repository_id: Option<i64>,
    operation: &str,
    vcs_type: &str,
    success: bool,
    summary: &str,
    output: &str,
    warning: Option<&str>,
) -> Result<i64, String> {
    connection
        .execute(
            "INSERT INTO operation_logs (repository_id, operation, vcs_type, success, summary, output, warning)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![repository_id, operation, vcs_type, success, summary, output, warning],
        )
        .map_err(|error| error.to_string())?;
    Ok(connection.last_insert_rowid())
}

pub fn list_operation_logs(
    connection: &Connection,
    repository_id: Option<i64>,
    limit: i64,
    offset: i64,
) -> Result<Vec<OperationLog>, String> {
    let (sql, repo_param): (&str, Vec<Box<dyn rusqlite::types::ToSql>>) = if let Some(repo_id) = repository_id {
        (
            "SELECT id, repository_id, operation, vcs_type, success, summary, output, warning, created_at
             FROM operation_logs
             WHERE repository_id = ?1
             ORDER BY created_at DESC
             LIMIT ?2 OFFSET ?3",
            vec![Box::new(repo_id), Box::new(limit), Box::new(offset)],
        )
    } else {
        (
            "SELECT id, repository_id, operation, vcs_type, success, summary, output, warning, created_at
             FROM operation_logs
             ORDER BY created_at DESC
             LIMIT ?1 OFFSET ?2",
            vec![Box::new(limit), Box::new(offset)],
        )
    };

    let mut statement = connection.prepare(sql).map_err(|error| error.to_string())?;
    let params_refs: Vec<&dyn rusqlite::types::ToSql> = repo_param.iter().map(|p| p.as_ref()).collect();
    let rows = statement
        .query_map(params_refs.as_slice(), |row| {
            Ok(OperationLog {
                id: row.get(0)?,
                repository_id: row.get(1)?,
                operation: row.get(2)?,
                vcs_type: row.get(3)?,
                success: row.get::<_, i32>(4)? != 0,
                summary: row.get(5)?,
                output: row.get(6)?,
                warning: row.get(7)?,
                created_at: row.get(8)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;

    Ok(rows)
}

pub fn clear_old_operation_logs(connection: &Connection, before_days: i64) -> Result<usize, String> {
    connection
        .execute(
            "DELETE FROM operation_logs WHERE created_at < datetime('now', ?1)",
            params![format!("-{} days", before_days)],
        )
        .map_err(|error| error.to_string())
}

// ── Commit Hooks ──────────────────────────────────────────────────────────

pub fn get_commit_hooks(connection: &Connection, repository_id: i64) -> Result<Vec<CommitHook>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, repository_id, hook_type, enabled, shell, script, created_at, updated_at
             FROM commit_hooks WHERE repository_id = ?1 ORDER BY hook_type",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(params![repository_id], |row| {
            Ok(CommitHook {
                id: row.get(0)?,
                repository_id: row.get(1)?,
                hook_type: row.get(2)?,
                enabled: row.get::<_, i32>(3)? != 0,
                shell: row.get(4)?,
                script: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    Ok(rows)
}

pub fn save_commit_hooks(connection: &Connection, repository_id: i64, hooks: &[CommitHookInput]) -> Result<(), String> {
    for hook in hooks {
        connection
            .execute(
                "INSERT INTO commit_hooks (repository_id, hook_type, enabled, shell, script)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(repository_id, hook_type) DO UPDATE SET
                 enabled = excluded.enabled, shell = excluded.shell, script = excluded.script,
                 updated_at = CURRENT_TIMESTAMP",
                params![repository_id, hook.hook_type, hook.enabled as i32, hook.shell, hook.script],
            )
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

// ── Quality Scripts ───────────────────────────────────────────────────────

pub fn get_quality_scripts(connection: &Connection, repository_id: i64) -> Result<Vec<QualityScript>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, repository_id, name, enabled, shell, script, last_status, last_duration_ms, last_output, created_at, updated_at
             FROM quality_scripts WHERE repository_id = ?1 ORDER BY name",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(params![repository_id], |row| {
            Ok(QualityScript {
                id: row.get(0)?,
                repository_id: row.get(1)?,
                name: row.get(2)?,
                enabled: row.get::<_, i32>(3)? != 0,
                shell: row.get(4)?,
                script: row.get(5)?,
                last_status: row.get(6)?,
                last_duration_ms: row.get(7)?,
                last_output: row.get(8)?,
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    Ok(rows)
}

pub fn upsert_quality_script(connection: &Connection, input: &QualityScriptInput) -> Result<i64, String> {
    connection
        .execute(
            "INSERT INTO quality_scripts (repository_id, name, enabled, shell, script)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT DO UPDATE SET
             enabled = excluded.enabled, shell = excluded.shell, script = excluded.script,
             updated_at = CURRENT_TIMESTAMP",
            params![input.repository_id, input.name, input.enabled as i32, input.shell, input.script],
        )
        .map_err(|error| error.to_string())?;
    Ok(connection.last_insert_rowid())
}

pub fn delete_quality_script(connection: &Connection, id: i64) -> Result<(), String> {
    connection
        .execute("DELETE FROM quality_scripts WHERE id = ?1", params![id])
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn update_quality_script_result(
    connection: &Connection,
    id: i64,
    success: bool,
    duration_ms: i64,
    output: &str,
) -> Result<(), String> {
    let status = if success { "pass" } else { "fail" };
    connection
        .execute(
            "UPDATE quality_scripts SET last_status = ?1, last_duration_ms = ?2, last_output = ?3, updated_at = CURRENT_TIMESTAMP WHERE id = ?4",
            params![status, duration_ms, output, id],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}
