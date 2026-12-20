use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::HostState;

#[derive(Serialize)]
pub struct FsEntry {
    path: String,
    size: u64,
    mtime: u64,
}

pub struct VaultWatcher {
    inner: Mutex<Option<RecommendedWatcher>>,
}

impl VaultWatcher {
    /// 新 watcher 建成功后才替换旧的；失败时旧 watcher 仍继续服务。
    pub fn replace(&self, app: &AppHandle, vault: &Path) -> Result<(), String> {
        let watcher = create_watcher(app, vault).map_err(|error| error.to_string())?;
        let mut inner = self.inner.lock().map_err(|error| error.to_string())?;
        *inner = Some(watcher);
        Ok(())
    }
}

pub(crate) fn validate_relative(relative: &str) -> Result<PathBuf, String> {
    let path = Path::new(relative);
    if relative.is_empty() || path.is_absolute() {
        return Err(format!("非法路径：{relative}"));
    }
    for component in path.components() {
        match component {
            Component::Normal(_) => {}
            _ => return Err(format!("非法路径：{relative}")),
        }
    }
    Ok(path.to_path_buf())
}

fn vault_path(state: &HostState, relative: &str) -> Result<PathBuf, String> {
    Ok(state.current_vault().join(validate_relative(relative)?))
}

fn relative_path(vault: &Path, path: &Path) -> Option<String> {
    let relative = path.strip_prefix(vault).ok()?;
    Some(relative.to_string_lossy().replace('\\', "/"))
}

#[tauri::command]
pub fn fs_read(state: State<'_, HostState>, path: String) -> Result<Option<Vec<u8>>, String> {
    let target = vault_path(&state, &path)?;
    match fs::read(target) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

pub(crate) fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| format!("没有父目录：{}", target.display()))?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let temp = parent.join(format!(".skein-{}-{nonce}.tmp", std::process::id()));
    {
        let mut file = fs::File::create(&temp).map_err(|error| error.to_string())?;
        file.write_all(bytes).map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
    }
    // rename 是提交点。Unix 上 rename 覆盖已有文件是原子的；Windows 上 rename
    // 不能覆盖，所以先把旧文件挪成同目录备份，提交成功再删备份，失败就回滚。
    // 比“先删再 rename”多一个回滚点：rename 失败时旧内容还在。
    match fs::rename(&temp, target) {
        Ok(()) => return Ok(()),
        Err(error) if !target.exists() => {
            let _ = fs::remove_file(&temp);
            return Err(error.to_string());
        }
        Err(_) => {}
    }

    let backup = parent.join(format!(".skein-{}-{nonce}.bak", std::process::id()));
    if let Err(error) = fs::rename(target, &backup) {
        let _ = fs::remove_file(&temp);
        return Err(error.to_string());
    }
    match fs::rename(&temp, target) {
        Ok(()) => {
            let _ = fs::remove_file(&backup);
            Ok(())
        }
        Err(error) => {
            let _ = fs::rename(&backup, target);
            let _ = fs::remove_file(&temp);
            Err(error.to_string())
        }
    }
}

#[tauri::command]
pub fn fs_write(state: State<'_, HostState>, path: String, bytes: Vec<u8>) -> Result<(), String> {
    let target = vault_path(&state, &path)?;
    write_atomic(&target, &bytes)
}

#[tauri::command]
pub fn fs_rename(state: State<'_, HostState>, from: String, to: String) -> Result<(), String> {
    let source = vault_path(&state, &from)?;
    let target = vault_path(&state, &to)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    fs::rename(source, target).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn fs_delete(state: State<'_, HostState>, path: String) -> Result<(), String> {
    let target = vault_path(&state, &path)?;
    match fs::remove_file(target) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn walk(vault: &Path, dir: &Path, prefix: &str, entries: &mut Vec<FsEntry>) -> Result<(), String> {
    let read = fs::read_dir(dir).map_err(|error| error.to_string())?;
    for item in read {
        let item = item.map_err(|error| error.to_string())?;
        let file_type = item.file_type().map_err(|error| error.to_string())?;
        let path = item.path();
        if file_type.is_dir() {
            walk(vault, &path, prefix, entries)?;
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        let relative = match relative_path(vault, &path) {
            Some(relative) => relative,
            None => continue,
        };
        if !relative.starts_with(prefix) {
            continue;
        }
        let metadata = item.metadata().map_err(|error| error.to_string())?;
        let mtime = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as u64)
            .unwrap_or(0);
        entries.push(FsEntry {
            path: relative,
            size: metadata.len(),
            mtime,
        });
    }
    Ok(())
}

pub(crate) fn collect_entries(vault: &Path, prefix: &str) -> Result<Vec<FsEntry>, String> {
    let mut entries = Vec::new();
    walk(vault, vault, prefix, &mut entries)?;
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

#[tauri::command]
pub fn fs_list(state: State<'_, HostState>, prefix: String) -> Result<Vec<FsEntry>, String> {
    collect_entries(&state.current_vault(), &prefix)
}

fn emit_event(app: &AppHandle, vault: &Path, event: Event) {
    if event.paths.is_empty() {
        return;
    }
    let paths: Vec<String> = event
        .paths
        .iter()
        .filter_map(|path| relative_path(vault, path))
        .filter(|path| !path.ends_with(".tmp"))
        .collect();
    if paths.is_empty() {
        return;
    }
    let payload = match event.kind {
        EventKind::Create(_) => serde_json::json!({ "type": "create", "path": paths[0] }),
        EventKind::Remove(_) => serde_json::json!({ "type": "delete", "path": paths[0] }),
        EventKind::Modify(notify::event::ModifyKind::Name(_)) if paths.len() >= 2 => {
            serde_json::json!({ "type": "rename", "from": paths[0], "to": paths[1] })
        }
        EventKind::Modify(_) => serde_json::json!({ "type": "modify", "path": paths[0] }),
        _ => return,
    };
    let _ = app.emit("fs/change", payload);
}

fn create_watcher(
    app: &AppHandle,
    vault: &Path,
) -> Result<RecommendedWatcher, Box<dyn std::error::Error>> {
    let path = vault.to_path_buf();
    let app = app.clone();
    let mut watcher = RecommendedWatcher::new(
        move |result: Result<Event, notify::Error>| {
            if let Ok(event) = result {
                emit_event(&app, &path, event);
            }
        },
        Config::default(),
    )?;
    watcher.watch(vault, RecursiveMode::Recursive)?;
    Ok(watcher)
}

pub fn start_watcher(
    app: AppHandle,
    vault: PathBuf,
) -> Result<VaultWatcher, Box<dyn std::error::Error>> {
    let watcher = create_watcher(&app, &vault)?;
    Ok(VaultWatcher {
        inner: Mutex::new(Some(watcher)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default();
        let dir = std::env::temp_dir().join(format!("skein-{name}-{nonce}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn relative_paths_only() {
        assert!(validate_relative("notes/a.md").is_ok());
        for bad in ["", "/etc/passwd", "../escape", "a/../b", "./a", "."] {
            assert!(validate_relative(bad).is_err(), "{bad} 应该被拒绝");
        }
    }

    #[test]
    fn atomic_write_creates_parents_and_replaces() {
        let dir = temp_dir("atomic");
        let target = dir.join("notes").join("a.md");
        write_atomic(&target, b"one").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"one");
        write_atomic(&target, b"two").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"two");
        let leftovers: Vec<_> = fs::read_dir(dir.join("notes"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(leftovers.len(), 1, "临时文件应被 rename 掉");
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn list_respects_prefix_and_recurses() {
        let dir = temp_dir("list");
        write_atomic(&dir.join("notes/a.md"), b"a").unwrap();
        write_atomic(&dir.join("notes/b.md"), b"bb").unwrap();
        write_atomic(&dir.join("other/c.md"), b"c").unwrap();
        let entries = collect_entries(&dir, "notes/").unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].path, "notes/a.md");
        assert_eq!(entries[1].size, 2);
        assert!(collect_entries(&dir, "nope/").unwrap().is_empty());
        fs::remove_dir_all(dir).ok();
    }
}
