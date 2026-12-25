fn main() {
    #[cfg(windows)]
    ensure_rc_exe();
    tauri_build::build()
}

/// Windows SDK's rc.exe is often not on PATH; tauri-winres needs it to embed
/// the application icon and manifest. Discover it from the installed SDKs.
#[cfg(windows)]
fn ensure_rc_exe() {
    if std::env::var_os("RC").is_some() {
        return;
    }
    let arch = match std::env::var("TAURI_ENV_TARGET_TRIPLE").as_deref() {
        Ok(t) if t.contains("aarch64") => "arm64",
        Ok(t) if t.contains("i686") => "x86",
        _ => "x64",
    };
    let mut roots: Vec<std::path::PathBuf> = Vec::new();
    for key in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Ok(dir) = std::env::var(key) {
            roots.push(std::path::PathBuf::from(dir).join("Windows Kits/10/bin"));
        }
    }
    let mut candidates: Vec<std::path::PathBuf> = Vec::new();
    for root in roots {
        if let Ok(entries) = std::fs::read_dir(&root) {
            for entry in entries.flatten() {
                let rc = entry.path().join(arch).join("rc.exe");
                if rc.is_file() {
                    candidates.push(rc);
                }
            }
        }
    }
    candidates.sort();
    if let Some(rc) = candidates.pop() {
        println!("cargo:warning=Using Windows SDK resource compiler: {}", rc.display());
        std::env::set_var("RC", rc);
    }
}
