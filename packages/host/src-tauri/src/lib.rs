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

pub struct HostState {
    pub vault: PathBuf,
    pub store: Mutex<Connection>,
}

impl HostState {
    pub fn new(vault: PathBuf, db_path: &Path) -> Result<Self, String> {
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
        Ok(Self {
            vault,
            store: Mutex::new(connection),
        })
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let vault = match configured_vault() {
                Some(path) => path,
                None => default_vault(app.handle())?,
            };
            std::fs::create_dir_all(&vault)?;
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Skein");
}
