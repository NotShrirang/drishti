//! Drishti Desktop: annotator-only client for the Drishti webapp backend.

// On Windows, do not open a black console window next to the app.
#![cfg_attr(windows, windows_subsystem = "windows")]

mod api;
mod app;
mod keys;
mod models;
mod store;
mod ui;
mod update;
mod worker;

use std::io::Read;
#[cfg(target_os = "linux")]
use std::os::linux::net::SocketAddrExt;
#[cfg(target_os = "linux")]
use std::os::unix::fs::MetadataExt;
#[cfg(target_os = "linux")]
use std::os::unix::net::{SocketAddr, UnixListener, UnixStream};

use eframe::egui;

/// Only one copy per Linux user may run, because two copies would both write the offline
/// outbox. An abstract socket is used as the lock: the kernel frees it if the app crashes.
#[cfg(target_os = "linux")]
fn single_instance() -> Option<UnixListener> {
    let uid = std::fs::metadata("/proc/self").map(|m| m.uid()).unwrap_or(0);
    let name = format!("drishti-desktop-{uid}");
    let addr = SocketAddr::from_abstract_name(name.as_bytes()).ok()?;
    // Started by "Restart to update": the old copy is closing. Wait for it to let go.
    if std::env::var_os(update::ENV_WAIT).is_some() {
        std::env::remove_var(update::ENV_WAIT);
        for _ in 0..75 {
            if let Ok(l) = UnixListener::bind_addr(&addr) {
                return Some(l);
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
    }
    match UnixListener::bind_addr(&addr) {
        Ok(l) => Some(l),
        Err(_) => {
            // Already running: ask it to come to the front, then quit.
            if UnixStream::connect_addr(&addr).is_ok() {
                eprintln!("Drishti is already running. Bringing it to the front.");
                std::process::exit(0);
            }
            None
        }
    }
}

/// Windows has no abstract sockets. The lock is a file opened with no sharing: Windows frees
/// it when the process ends, even after a crash. The running copy also listens on a local TCP
/// port (saved next to the lock), so a second copy can ask it to come to the front.
#[cfg(windows)]
struct Instance {
    _lock: std::fs::File,
    listener: std::net::TcpListener,
}

#[cfg(windows)]
fn single_instance() -> Option<Instance> {
    use std::net::{Ipv4Addr, TcpListener, TcpStream};
    use std::os::windows::fs::OpenOptionsExt;

    let dir = store::data_root();
    std::fs::create_dir_all(&dir).ok()?;
    let lock_path = dir.join("instance.lock");
    let port_path = dir.join("instance.port");
    let try_lock = || std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).share_mode(0).open(&lock_path);

    let mut lock = try_lock();
    // Started by "Restart to update": the old copy is closing. Wait for it to let go.
    if std::env::var_os(update::ENV_WAIT).is_some() {
        std::env::remove_var(update::ENV_WAIT);
        for _ in 0..75 {
            if lock.is_ok() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
            lock = try_lock();
        }
    }
    match lock {
        Ok(file) => {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).ok()?;
            let port = listener.local_addr().ok()?.port();
            let _ = store::write_atomic(&port_path, port.to_string().as_bytes());
            Some(Instance { _lock: file, listener })
        }
        // 32 = ERROR_SHARING_VIOLATION: another copy holds the lock. Ask it to come to the
        // front, then quit. Quit even if it does not answer, so two copies never write the
        // same outbox.
        Err(e) if e.raw_os_error() == Some(32) => {
            let port = std::fs::read_to_string(&port_path).ok().and_then(|s| s.trim().parse::<u16>().ok());
            if let Some(port) = port {
                let addr = (Ipv4Addr::LOCALHOST, port).into();
                let _ = TcpStream::connect_timeout(&addr, std::time::Duration::from_secs(1));
            }
            std::process::exit(0);
        }
        // Some other problem with the lock file. Run anyway, like Linux does.
        Err(_) => None,
    }
}

/// When a second copy starts, it connects to us. Raise our window.
fn spawn_focus_listener<S: Read>(incoming: impl Iterator<Item = S> + Send + 'static, ctx: egui::Context) {
    std::thread::spawn(move || {
        for mut s in incoming {
            let _ = s.read(&mut [0u8; 1]);
            ctx.send_viewport_cmd(egui::ViewportCommand::Minimized(false));
            ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
            ctx.request_repaint();
        }
    });
}

#[cfg(target_os = "linux")]
fn listen_for_focus(l: UnixListener, ctx: egui::Context) {
    spawn_focus_listener(std::iter::from_fn(move || l.accept().ok().map(|(s, _)| s)), ctx);
}

#[cfg(windows)]
fn listen_for_focus(inst: Instance, ctx: egui::Context) {
    // Keep the lock file open for as long as the app runs.
    let Instance { _lock, listener } = inst;
    spawn_focus_listener(
        std::iter::from_fn(move || {
            let _keep = &_lock;
            listener.accept().ok().map(|(s, _)| s)
        }),
        ctx,
    );
}

fn main() -> eframe::Result<()> {
    if std::env::args().nth(1).as_deref() == Some("--version") {
        println!("drishti-desktop {}", update::VERSION);
        return Ok(());
    }
    // Switch to a newer downloaded version before doing anything else.
    update::run_newer_if_any();
    let listener = single_instance();

    let icon = image::load_from_memory(include_bytes!("../assets/icon.png")).ok().map(|i| {
        let i = i.to_rgba8();
        egui::IconData { width: i.width(), height: i.height(), rgba: i.into_raw() }
    });

    let mut viewport = egui::ViewportBuilder::default()
        .with_title("Drishti - Annotation Tool")
        .with_app_id("drishti-desktop")
        .with_inner_size([1366.0, 768.0])
        .with_min_inner_size([960.0, 600.0])
        .with_maximized(true);
    if let Some(i) = icon {
        viewport = viewport.with_icon(i);
    }

    let options = eframe::NativeOptions {
        viewport,
        // OpenGL backend, no MSAA, no depth buffer. Cheapest setup for weak iGPUs.
        renderer: eframe::Renderer::Glow,
        vsync: true,
        multisampling: 0,
        depth_buffer: 0,
        stencil_buffer: 0,
        hardware_acceleration: eframe::HardwareAcceleration::Preferred,
        persist_window: false,
        // Dithering costs a little per pixel. It matters on PCs that fall back to software OpenGL.
        dithering: false,
        ..Default::default()
    };

    eframe::run_native(
        "Drishti",
        options,
        Box::new(move |cc| {
            if let Some(l) = listener {
                listen_for_focus(l, cc.egui_ctx.clone());
            }
            ui::apply_style(&cc.egui_ctx);
            Ok(Box::new(app::App::new(cc)))
        }),
    )
}
