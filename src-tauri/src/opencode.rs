use serde::Serialize;
use std::env;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Windows Job Object that owns the spawned `opencode serve` process tree.
/// Closing the job handle terminates every descendant automatically without
/// spawning any external process-termination utility.
#[cfg(windows)]
struct JobGuard {
    handle: windows_sys::Win32::Foundation::HANDLE,
}

// The job handle is exclusively owned by this wrapper and may be closed from
// any thread (e.g. the Tauri window-destroyed event on the main thread).
#[cfg(windows)]
unsafe impl Send for JobGuard {}
#[cfg(windows)]
unsafe impl Sync for JobGuard {}

#[cfg(windows)]
impl JobGuard {
    fn spawn(cmd: &mut Command) -> std::io::Result<(Child, Self)> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Foundation::HANDLE;
        use windows_sys::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            JobObjectExtendedLimitInformation,
        };

        let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if job.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        let guard = Self { handle: job };

        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let ok = unsafe {
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &limits as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error());
        }

        let mut child = cmd.spawn()?;
        let assigned = unsafe { AssignProcessToJobObject(job, child.as_raw_handle() as HANDLE) };
        if assigned == 0 {
            let err = std::io::Error::last_os_error();
            let _ = child.kill();
            return Err(err);
        }
        Ok((child, guard))
    }
}

#[cfg(windows)]
impl Drop for JobGuard {
    fn drop(&mut self) {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::JobObjects::TerminateJobObject;
        unsafe {
            TerminateJobObject(self.handle, 0);
            CloseHandle(self.handle);
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    pub base_url: String,
    pub bin_path: String,
    pub version: Option<String>,
    pub logs: Vec<String>,
}

struct RunningServer {
    child: Child,
    #[cfg(windows)]
    job: JobGuard,
    info: ServerInfo,
    stderr_logs: Arc<Mutex<Vec<String>>>,
}

pub struct ServerState {
    inner: Mutex<Option<RunningServer>>,
}

impl Default for ServerState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }
}

impl ServerState {
    pub fn snapshot(&self) -> Option<ServerInfo> {
        let guard = self.inner.lock().ok()?;
        let running = guard.as_ref()?;
        if is_alive(&running.info.base_url) {
            let mut info = running.info.clone();
            if let Ok(logs) = running.stderr_logs.lock() {
                info.logs = logs.clone();
            }
            Some(info)
        } else {
            None
        }
    }

    pub fn stop(&self) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        if let Some(running) = guard.take() {
            let mut child = running.child;
            terminate(&mut child);
            // Closing the Job handle terminates any leftover descendants on Windows.
            #[cfg(windows)]
            drop(running.job);
        }
        Ok(())
    }

    pub fn start(&self, explicit_bin: Option<String>) -> Result<ServerInfo, String> {
        // Reuse a healthy existing server.
        if let Some(info) = self.snapshot() {
            return Ok(info);
        }
        self.stop()?;

        let bin = find_opencode(explicit_bin.as_deref())
            .ok_or_else(|| "未找到 opencode 可执行文件，请在设置中手动指定路径".to_string())?;
        let bin_path = bin.to_string_lossy().to_string();

        let mut cmd = Command::new(&bin);
        cmd.args(["serve", "--port", "0"])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        // opencode.exe is a console-subsystem binary; suppress its console
        // window so the GUI app does not leave a blank terminal on screen.
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        #[cfg(windows)]
        let (mut child, job) = JobGuard::spawn(&mut cmd)
            .map_err(|e| format!("启动 opencode serve 失败 ({}): {}", bin_path, e))?;
        #[cfg(not(windows))]
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("启动 opencode serve 失败 ({}): {}", bin_path, e))?;

        let stderr_logs: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let stderr_handle = child.stderr.take();
        let stderr_clone = stderr_logs.clone();
        std::thread::spawn(move || {
            if let Some(stderr) = stderr_handle {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    if let Ok(mut logs) = stderr_clone.lock() {
                        logs.push(line);
                        if logs.len() > 60 {
                            logs.remove(0);
                        }
                    }
                }
            }
        });

        let stdout_handle = child.stdout.take();
        let (tx, rx) = mpsc::channel::<String>();
        std::thread::spawn(move || {
            if let Some(stdout) = stdout_handle {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    if tx.send(line).is_err() {
                        break;
                    }
                }
            }
        });

        let deadline = Instant::now() + Duration::from_secs(20);
        let mut base_url: Option<String> = None;
        let mut stdout_lines: Vec<String> = Vec::new();

        while Instant::now() < deadline {
            match rx.recv_timeout(Duration::from_millis(250)) {
                Ok(line) => {
                    stdout_lines.push(line.clone());
                    if let Some(url) = parse_listening_url(&line) {
                        base_url = Some(url);
                        break;
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if child.try_wait().ok().flatten().is_some() {
                        break;
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }

        let base_url = match base_url {
            Some(url) => url,
            None => {
                terminate(&mut child);
                #[cfg(windows)]
                drop(job);
                let mut detail = stdout_lines.join("\n");
                if let Ok(logs) = stderr_logs.lock() {
                    if !detail.is_empty() {
                        detail.push('\n');
                    }
                    detail.push_str(&logs.join("\n"));
                }
                return Err(format!(
                    "等待 opencode 服务启动超时，未解析到监听地址。\n{}",
                    detail.trim()
                ));
            }
        };

        // Wait until the health endpoint responds.
        let health_deadline = Instant::now() + Duration::from_secs(8);
        while Instant::now() < health_deadline {
            if is_alive(&base_url) {
                break;
            }
            std::thread::sleep(Duration::from_millis(150));
        }

        let version = fetch_health_version(&base_url);
        let info = ServerInfo {
            base_url,
            bin_path,
            version,
            logs: Vec::new(),
        };

        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        *guard = Some(RunningServer {
            child,
            #[cfg(windows)]
            job,
            info: info.clone(),
            stderr_logs,
        });
        Ok(info)
    }
}

fn parse_listening_url(line: &str) -> Option<String> {
    let marker = "listening on ";
    let idx = line.find(marker)?;
    let rest = line[idx + marker.len()..].trim();
    let url = rest.split_whitespace().next()?;
    if url.starts_with("http://") || url.starts_with("https://") {
        Some(url.trim_end_matches('/').to_string())
    } else {
        None
    }
}

fn is_alive(base_url: &str) -> bool {
    let addr = base_url
        .trim_start_matches("http://")
        .trim_start_matches("https://");
    let host_port = addr.split('/').next().unwrap_or(addr);
    let Ok(addrs) = host_port.to_socket_addrs() else {
        return false;
    };
    for socket in addrs {
        let Ok(mut stream) = TcpStream::connect_timeout(&socket, Duration::from_millis(400)) else {
            continue;
        };
        let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
        let req = "GET /global/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n";
        if stream.write_all(req.as_bytes()).is_ok() {
            let mut buf = [0u8; 256];
            if let Ok(n) = stream.read(&mut buf) {
                let text = String::from_utf8_lossy(&buf[..n]);
                if text.contains("200 OK") {
                    return true;
                }
            }
        }
    }
    false
}

fn fetch_health_version(base_url: &str) -> Option<String> {
    let addr = base_url
        .trim_start_matches("http://")
        .trim_start_matches("https://");
    let host_port = addr.split('/').next().unwrap_or(addr);
    let mut stream = TcpStream::connect(host_port).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let req = "GET /global/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n";
    stream.write_all(req.as_bytes()).ok()?;
    let mut buf = [0u8; 2048];
    let n = stream.read(&mut buf).ok()?;
    let text = String::from_utf8_lossy(&buf[..n]);
    let body = text.split("\r\n\r\n").nth(1)?;
    let value: serde_json::Value = serde_json::from_str(body.trim()).ok()?;
    value.get("version").and_then(|v| v.as_str()).map(String::from)
}

fn terminate(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

/// Locate the standalone native `opencode.exe` referenced by npm's shim.
/// Only native executables are returned; shell shims are resolved, never run.
pub fn find_opencode(explicit: Option<&str>) -> Option<PathBuf> {
    if let Some(raw) = explicit {
        let p = PathBuf::from(raw);
        if let Some(resolved) = resolve_binary(&p) {
            return Some(resolved);
        }
        return None;
    }

    if let Ok(raw) = env::var("OPENCODE_BIN") {
        if let Some(resolved) = resolve_binary(&PathBuf::from(raw)) {
            return Some(resolved);
        }
    }

    // 1. Search PATH for the native executable.
    if let Some(paths) = env::var_os("PATH") {
        for dir in env::split_paths(&paths) {
            for name in ["opencode.exe", "opencode"] {
                let candidate = dir.join(name);
                if let Some(resolved) = resolve_binary(&candidate) {
                    return Some(resolved);
                }
            }
        }
    }

    // 2. Known installation locations.
    let home = env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_default();
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(appdata) = env::var("APPDATA") {
        roots.push(PathBuf::from(&appdata)); // %APPDATA%\npm\...
        roots.push(PathBuf::from(&appdata).join("nvm"));
    }
    if let Ok(local) = env::var("LOCALAPPDATA") {
        roots.push(PathBuf::from(local));
    }
    roots.push(home.join(".bun").join("bin"));
    roots.push(home.join(".local").join("bin"));
    roots.push(PathBuf::from("D:/Tools/nvm"));
    roots.push(PathBuf::from("C:/nvm4w/nodejs"));
    roots.push(PathBuf::from("C:/Program Files/nodejs"));

    for root in &roots {
        let direct = [
            root.join("node_modules/opencode-ai/bin/opencode.exe"),
            root.join("npm/node_modules/opencode-ai/bin/opencode.exe"),
            root.join("opencode.exe"),
        ];
        for candidate in direct {
            if let Some(resolved) = resolve_binary(&candidate) {
                return Some(resolved);
            }
        }

        // nvm versioned directories: <nvm-root>/v*/node_modules/opencode-ai/bin/opencode.exe
        if let Ok(entries) = fs::read_dir(root) {
            let mut versions: Vec<PathBuf> = entries
                .filter_map(Result::ok)
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|s| s.starts_with('v'))
                        .unwrap_or(false)
                        && p.is_dir()
                })
                .collect();
            versions.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
            for version_dir in versions {
                let candidate = version_dir.join("node_modules/opencode-ai/bin/opencode.exe");
                if let Some(resolved) = resolve_binary(&candidate) {
                    return Some(resolved);
                }
                let shim = version_dir.join("opencode.cmd");
                if let Some(resolved) = resolve_binary(&shim) {
                    return Some(resolved);
                }
            }
        }
    }

    None
}

fn resolve_binary(path: &Path) -> Option<PathBuf> {
    if !path.exists() {
        return None;
    }
    let name = path.file_name()?.to_str()?.to_lowercase();
    #[cfg(windows)]
    if name != "opencode.cmd" && name != "opencode.bat" && !name.ends_with(".exe") {
        // Skip extensionless POSIX shell shims on Windows (os error 193).
        return None;
    }
    if name == "opencode.cmd" || name == "opencode.bat" {
        // npm shim: "%dp0%\node_modules\opencode-ai\bin\opencode.exe" %*
        // Only resolve the underlying native executable, never run the shim.
        let exe = path.parent()?.join("node_modules/opencode-ai/bin/opencode.exe");
        return exe.is_file().then_some(exe);
    }
    if path.is_file() {
        return Some(path.to_path_buf());
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_local_opencode() {
        let bin = find_opencode(None).expect("opencode executable should be found");
        assert!(bin.to_string_lossy().contains("opencode"));
        assert!(!bin.to_string_lossy().to_lowercase().ends_with(".cmd"));
    }

    #[test]
    fn parses_listening_url() {
        assert_eq!(
            parse_listening_url("opencode server listening on http://127.0.0.1:57205"),
            Some("http://127.0.0.1:57205".to_string())
        );
        assert_eq!(parse_listening_url("Warning: OPENCODE_SERVER_PASSWORD is not set"), None);
    }

    #[test]
    fn starts_and_stops_opencode_server() {
        let state = ServerState::default();
        let info = state.start(None).expect("failed to start opencode serve");
        assert!(info.base_url.starts_with("http://127.0.0.1:"));
        assert!(is_alive(&info.base_url), "health endpoint should respond");
        state.stop().expect("failed to stop server");
    }
}
