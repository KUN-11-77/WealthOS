//! WealthOS desktop shell.
//!
//! The product is local-first: this shell only guarantees that the core service is
//! running on 127.0.0.1:8765 and then shows it in a native window. It never proxies
//! traffic, never opens a port itself and never injects credentials.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{TcpStream, SocketAddr};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const HOST: &str = "127.0.0.1";
const PORT: u16 = 8765;

fn core_is_up() -> bool {
    let addr: SocketAddr = format!("{HOST}:{PORT}").parse().expect("valid addr");
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

/// Locate the repository root from the shell binary location, or from WEALTHOS_HOME.
fn repo_root() -> Option<PathBuf> {
    if let Ok(home) = std::env::var("WEALTHOS_HOME") {
        return Some(PathBuf::from(home));
    }
    // apps/desktop/src-tauri/target/debug -> up five levels.
    let exe = std::env::current_exe().ok()?;
    let mut dir = exe.parent()?.to_path_buf();
    for _ in 0..5 {
        if dir.join("core/src/main.ts").exists() {
            return Some(dir);
        }
        dir = dir.parent()?.to_path_buf();
    }
    None
}

fn start_core() {
    if core_is_up() {
        return;
    }
    let Some(root) = repo_root() else {
        eprintln!("WealthOS: cannot locate the core service; run `node core/src/main.ts` first.");
        return;
    };
    let node = std::env::var("WEALTHOS_NODE").unwrap_or_else(|_| "node".to_string());
    let mut cmd = Command::new(node);
    cmd.arg("core/src/main.ts")
        .current_dir(&root)
        .env("WEALTHOS_PORT", PORT.to_string())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    match cmd.spawn() {
        Ok(_) => {}
        Err(err) => {
            eprintln!("WealthOS: failed to start the core service: {err}");
            return;
        }
    }
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        if core_is_up() {
            return;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    eprintln!("WealthOS: core service did not become ready within 15s.");
}

fn main() {
    tauri::Builder::default()
        .setup(|_app| {
            start_core();
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running WealthOS");
}
