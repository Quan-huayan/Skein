use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::HostState;

#[derive(Serialize)]
pub struct StoreEntry {
    key: String,
    value: serde_json::Value,
}

#[tauri::command]
pub fn store_get(
    state: State<'_, HostState>,
    scope: String,
    key: String,
) -> Result<Option<serde_json::Value>, String> {
    let connection = state.store.lock().map_err(|error| error.to_string())?;
    let mut statement = connection
        .prepare("SELECT value FROM kv WHERE scope = ?1 AND key = ?2")
        .map_err(|error| error.to_string())?;
    let mut rows = statement
        .query([scope, key])
        .map_err(|error| error.to_string())?;
    if let Some(row) = rows.next().map_err(|error| error.to_string())? {
        let raw: String = row.get(0).map_err(|error| error.to_string())?;
        return Ok(Some(
            serde_json::from_str(&raw).map_err(|error| error.to_string())?,
        ));
    }
    Ok(None)
}

#[tauri::command]
pub fn store_set(
    app: AppHandle,
    state: State<'_, HostState>,
    scope: String,
    key: String,
    value: serde_json::Value,
) -> Result<(), String> {
    let raw = serde_json::to_string(&value).map_err(|error| error.to_string())?;
    {
        let connection = state.store.lock().map_err(|error| error.to_string())?;
        connection
            .execute(
                "INSERT INTO kv (scope, key, value) VALUES (?1, ?2, ?3)
                 ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value",
                [&scope, &key, &raw],
            )
            .map_err(|error| error.to_string())?;
    }
    let _ = app.emit(
        "store/change",
        serde_json::json!({ "scope": scope, "key": key }),
    );
    Ok(())
}

#[tauri::command]
pub fn store_delete(
    app: AppHandle,
    state: State<'_, HostState>,
    scope: String,
    key: String,
) -> Result<(), String> {
    {
        let connection = state.store.lock().map_err(|error| error.to_string())?;
        connection
            .execute(
                "DELETE FROM kv WHERE scope = ?1 AND key = ?2",
                [&scope, &key],
            )
            .map_err(|error| error.to_string())?;
    }
    let _ = app.emit(
        "store/change",
        serde_json::json!({ "scope": scope, "key": key }),
    );
    Ok(())
}

#[tauri::command]
pub fn store_list(state: State<'_, HostState>, scope: String) -> Result<Vec<StoreEntry>, String> {
    let connection = state.store.lock().map_err(|error| error.to_string())?;
    let mut statement = connection
        .prepare("SELECT key, value FROM kv WHERE scope = ?1 ORDER BY key")
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([scope], |row| {
            let key: String = row.get(0)?;
            let raw: String = row.get(1)?;
            Ok((key, raw))
        })
        .map_err(|error| error.to_string())?;
    let mut entries = Vec::new();
    for row in rows {
        let (key, raw) = row.map_err(|error| error.to_string())?;
        entries.push(StoreEntry {
            key,
            value: serde_json::from_str(&raw).map_err(|error| error.to_string())?,
        });
    }
    Ok(entries)
}
