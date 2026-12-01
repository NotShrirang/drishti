//! Drishti Desktop: annotator-only client for the Drishti webapp backend.

mod api;
mod app;
mod models;
mod store;
mod ui;
mod update;
mod worker;

use std::io::Read;
use std::os::linux::net::SocketAddrExt;
use std::os::unix::fs::MetadataExt;
use std::os::unix::net::{SocketAddr, UnixListener, UnixStream};

use eframe::egui;

/// Only one copy per Linux user may run, because two copies would both write the offline
/// outbox. An abstract socket is used as the lock: the kernel frees it if the app crashes.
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

/// When a second copy starts, it connects to our socket. Raise our window.
fn spawn_focus_listener(listener: UnixListener, ctx: egui::Context) {
    std::thread::spawn(move || {
        for mut s in listener.incoming().flatten() {
            let _ = s.read(&mut [0u8; 1]);
            ctx.send_viewport_cmd(egui::ViewportCommand::Minimized(false));
            ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
            ctx.request_repaint();
        }
    });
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
                spawn_focus_listener(l, cc.egui_ctx.clone());
            }
            ui::apply_style(&cc.egui_ctx);
            Ok(Box::new(app::App::new(cc)))
        }),
    )
}
