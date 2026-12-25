mod opencode;

use opencode::{ServerInfo, ServerState};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
fn start_server(
    state: State<'_, ServerState>,
    explicit_bin: Option<String>,
) -> Result<ServerInfo, String> {
    state.start(explicit_bin)
}

#[tauri::command]
fn stop_server(state: State<'_, ServerState>) -> Result<(), String> {
    state.stop()
}

#[tauri::command]
fn server_status(state: State<'_, ServerState>) -> Option<ServerInfo> {
    state.snapshot()
}

#[tauri::command]
fn probe_opencode(explicit_bin: Option<String>) -> Option<String> {
    opencode::find_opencode(explicit_bin.as_deref())
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
async fn pick_directory(app: AppHandle, initial: Option<String>) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        if let Some(dir) = initial {
            builder = builder.set_directory(dir);
        }
        match builder.blocking_pick_folder() {
            Some(file_path) => {
                let resolved = file_path
                    .simplified()
                    .into_path()
                    .map_err(|e| format!("解析选择的目录失败: {e}"))?;
                Ok(Some(resolved.to_string_lossy().to_string()))
            }
            None => Ok(None),
        }
    })
    .await
    .map_err(|e| format!("弹出目录选择器失败: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ServerState::default())
        .invoke_handler(tauri::generate_handler![
            start_server,
            stop_server,
            server_status,
            probe_opencode,
            pick_directory
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            if let Some(window) = app.get_webview_window("main") {
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::Destroyed = event {
                        if let Some(state) = handle.try_state::<ServerState>() {
                            let _ = state.stop();
                        }
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
