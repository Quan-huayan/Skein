use std::path::PathBuf;

use tauri::{AppHandle, State};

use crate::fs::VaultWatcher;
use crate::HostState;

fn sanitize_vault_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("仓库名称不能为空".into());
    }
    if trimmed == "." || trimmed == ".." || trimmed.chars().any(|c| c == '/' || c == '\\' || c == '\0') {
        return Err("仓库名称不能包含路径分隔符".into());
    }
    if trimmed.chars().count() > 80 {
        return Err("仓库名称不能超过 80 个字符".into());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
pub fn vault_current(state: State<'_, HostState>) -> Result<String, String> {
    Ok(state.current_vault().to_string_lossy().into_owned())
}

#[tauri::command]
pub fn vault_create(state: State<'_, HostState>, name: String) -> Result<String, String> {
    let name = sanitize_vault_name(&name)?;
    // 新仓库放在当前仓库的父目录；用户可以之后再打开别处的文件夹。
    let current = state.current_vault();
    let parent = current
        .parent()
        .ok_or_else(|| "当前仓库没有父目录".to_string())?;
    let path = parent.join(&name);
    if path.exists() {
        return Err(format!("目录已存在：{}", path.display()));
    }
    std::fs::create_dir_all(&path).map_err(|error| error.to_string())?;
    let canonical = std::fs::canonicalize(&path).map_err(|error| error.to_string())?;
    Ok(canonical.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn vault_switch(
    app: AppHandle,
    state: State<'_, HostState>,
    watcher: State<'_, VaultWatcher>,
    path: String,
) -> Result<String, String> {
    let raw = PathBuf::from(path);
    if !raw.is_dir() {
        return Err(format!("仓库目录不存在：{}", raw.display()));
    }
    let canonical = std::fs::canonicalize(&raw).map_err(|error| error.to_string())?;
    let previous = state.current_vault();
    watcher.replace(&app, &canonical)?;
    if let Err(error) = state.switch_vault(&canonical) {
        let _ = watcher.replace(&app, &previous);
        return Err(error);
    }
    Ok(canonical.to_string_lossy().into_owned())
}
