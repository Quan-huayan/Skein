//! Skein host：只暴露窗口、vault 字节与 app-data；不懂笔记。
//!
//! 构建：`pnpm --filter @skein/host tauri build`（Linux 需要 webkit2gtk，
//! Windows 需要 MSVC Build Tools + WebView2）。

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::Connection;
use tauri::Manager;

mod fs;
mod store;
mod vault;

pub struct HostState {
    vault: Mutex<PathBuf>,
    store: Mutex<Connection>,
    default_vault: PathBuf,
    default_db: PathBuf,
    app_data: PathBuf,
}

fn open_store(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let connection = Connection::open(db_path).map_err(|error| error.to_string())?;
    connection
        .execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE IF NOT EXISTS kv (
               scope TEXT NOT NULL,
               key TEXT NOT NULL,
               value TEXT NOT NULL,
               PRIMARY KEY (scope, key)
             );",
        )
        .map_err(|error| error.to_string())?;
    Ok(connection)
}

/// 每个仓库有自己的 meta 数据库，不能在同一个 scope 里用 key 前缀混装。
fn vault_db_name(path: &Path) -> String {
    let text = path.to_string_lossy();
    let mut hash = 0xcbf29ce484222325_u64;
    for byte in text.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("vault-{hash:016x}.db")
}

impl HostState {
    pub fn new(vault: PathBuf, db_path: &Path) -> Result<Self, String> {
        let app_data = db_path
            .parent()
            .ok_or_else(|| "meta 数据库缺少父目录".to_string())?
            .to_path_buf();
        let connection = open_store(db_path)?;
        Ok(Self {
            vault: Mutex::new(vault.clone()),
            store: Mutex::new(connection),
            default_vault: vault,
            default_db: db_path.to_path_buf(),
            app_data,
        })
    }

    pub fn current_vault(&self) -> PathBuf {
        self.vault
            .lock()
            .map(|path| path.clone())
            .unwrap_or_default()
    }

    /// 切换仓库：先打开新仓库的 meta 数据库，成功后才替换指针。
    pub(crate) fn switch_vault(&self, path: &Path) -> Result<(), String> {
        let db = if path == self.default_vault {
            self.default_db.clone()
        } else {
            self.app_data.join(vault_db_name(path))
        };
        let connection = open_store(&db)?;
        let mut vault = self.vault.lock().map_err(|error| error.to_string())?;
        let mut store = self.store.lock().map_err(|error| error.to_string())?;
        *vault = path.to_path_buf();
        *store = connection;
        Ok(())
    }
}

fn configured_vault() -> Option<PathBuf> {
    match std::env::var("SKEIN_VAULT") {
        Ok(value) if !value.is_empty() => Some(PathBuf::from(value)),
        _ => None,
    }
}

/// 没设 `SKEIN_VAULT` 时的默认 vault。
///
/// Windows 放“文档”目录，其他平台放 home；逐个候选尝试创建，最后才退到
/// app-data。不能像以前那样用相对路径：从资源管理器或 System32 启动时 CWD
/// 不可预测，`create_dir_all` 失败会直接让应用起不来。
fn default_vault(app: &tauri::AppHandle) -> std::io::Result<PathBuf> {
    let mut bases = Vec::with_capacity(2);
    #[cfg(windows)]
    bases.push(app.path().document_dir().ok());
    #[cfg(not(windows))]
    bases.push(app.path().home_dir().ok());
    bases.push(app.path().app_data_dir().ok());

    for base in bases.into_iter().flatten() {
        let dir = base.join("SkeinVault");
        if std::fs::create_dir_all(&dir).is_ok() {
            return Ok(dir);
        }
    }
    Err(std::io::Error::other(
        "找不到可写的 vault 目录；请设置 SKEIN_VAULT 指向一个可写目录",
    ))
}


/// 打开外部入口。URL 在插件层已经校验；这里再挡一次脚本协议，避免 WebView
/// 里任何被注入的调用把危险协议直接交给宿主。
#[tauri::command]
fn open_external(target: String) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("入口地址不能为空".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    let blocked = [
        "javascript:",
        "data:",
        "vbscript:",
        "file:",
        "blob:",
        "about:",
        "chrome:",
        "view-source:",
        "ms-msdt:",
        "search-ms:",
        "shell:",
        "cmd:",
        "powershell:",
    ];
    if blocked.iter().any(|scheme| lower.starts_with(scheme)) {
        return Err("不支持的入口协议".to_string());
    }
    if !(lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:")
        || lower.starts_with("tel:")
        || lower.contains("://"))
    {
        return Err("入口地址缺少协议".to_string());
    }
    open::that(trimmed).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let vault = match configured_vault() {
                Some(path) => path,
                None => default_vault(app.handle())?,
            };
            std::fs::create_dir_all(&vault)?;
            let vault = std::fs::canonicalize(&vault).unwrap_or(vault);
            let db_path = app
                .path()
                .app_data_dir()
                .map_err(|error| error.to_string())?
                .join("skein.db");
            let state = HostState::new(vault.clone(), &db_path).map_err(|error| {
                Box::<dyn std::error::Error>::from(std::io::Error::other(error))
            })?;
            app.manage(state);
            let watcher = fs::start_watcher(app.handle().clone(), vault)?;
            app.manage(watcher);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fs::fs_read,
            fs::fs_write,
            fs::fs_rename,
            fs::fs_delete,
            fs::fs_list,
            store::store_get,
            store::store_set,
            store::store_delete,
            store::store_list,
            vault::vault_current,
            vault::vault_create,
            vault::vault_switch,
            open_external,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Skein");
}
