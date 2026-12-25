use std::cell::RefCell;
use std::env;
use std::cell::RefCell;
use std::panic::{self, AssertUnwindSafe};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Once;
use std::time::Instant;

use log::{error, info};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Clone, Debug)]
pub struct RequestContext {
    pub id: String,
    pub method: String,
    pub path: String,
}

thread_local! {
    static CURRENT_REQUEST: RefCell<Option<RequestContext>> = const { RefCell::new(None) };
}

static REQUEST_COUNTER: AtomicU64 = AtomicU64::new(1);
static PANIC_HOOK_ONCE: Once = Once::new();

pub fn generate_request_id() -> String {
    let n = REQUEST_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("req-{n}")
}

/// Runs `f` with a per-request context so panic logging can correlate failures.
pub fn run_with_request_context<F, R>(method: &str, path: &str, f: F) -> R
where
    F: FnOnce(&RequestContext) -> R,
{
    let ctx = RequestContext {
        id: generate_request_id(),
        method: method.to_string(),
        path: path.to_string(),
    };
    CURRENT_REQUEST.with(|cell| {
        *cell.borrow_mut() = Some(ctx.clone());
    });
    let result = panic::catch_unwind(AssertUnwindSafe(|| f(&ctx)));
    CURRENT_REQUEST.with(|cell| {
        *cell.borrow_mut() = None;
    });
    match result {
        Ok(v) => v,
        Err(payload) => panic::resume_unwind(payload),
    }
}

fn current_request() -> Option<RequestContext> {
    CURRENT_REQUEST.with(|cell| cell.borrow().clone())
}

/// Installs a panic hook that logs the current request path/method/id at error level.
pub fn install_panic_hook() {
    PANIC_HOOK_ONCE.call_once(|| {
        let previous = panic::take_hook();
        panic::set_hook(Box::new(move |info| {
            if let Some(ctx) = current_request() {
                error!(
                    "panic handling request request_id={} method={} path={}: {}",
                    ctx.id, ctx.method, ctx.path, info
                );
            } else {
                error!("panic outside request context: {}", info);
            }
            previous(info);
        }));
    });
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    env_logger::init();
    install_panic_hook();

    info!("Starting Lumenqraph API service");

    // Validate contract IDs at startup
    let contract_ids = env::var("CONTRACT_IDS")
        .map_err(|_| "Missing CONTRACT_IDS environment variable")?
        .split(',')
        .map(|id| id.trim().to_string())
        .collect::<Vec<_>>();

    if let Err(e) = lumenqraph_core::validate_contract_ids(&contract_ids) {
        error!("Invalid contract IDs at startup: {}", e);
        std::process::exit(1);
    }

    info!(
        "Contract IDs validation passed: {} contracts configured",
        contract_ids.len()
    );

    let addr = env::var("BIND_ADDR").unwrap_or_else(|_| "0.0.0.0:8080".to_string());
    let listener = TcpListener::bind(&addr).await?;
    info!("API service listening on {}", addr);

    loop {
        let (mut socket, _) = listener.accept().await?;
        tokio::spawn(async move {
            if let Err(e) = handle_connection(&mut socket).await {
                error!("request handling error: {}", e);
            }
        });
    }
}

async fn handle_connection(
    socket: &mut tokio::net::TcpStream,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let mut buf = [0u8; 4096];
    let start = Instant::now();
    let n = socket.read(&mut buf).await?;
    if n == 0 {
        return Ok(());
    }

    let req = String::from_utf8_lossy(&buf[..n]);
    let mut parts = req.lines().next().unwrap_or("").split_whitespace();
    let method = parts.next().unwrap_or("UNKNOWN").to_string();
    let path = parts.next().unwrap_or("-").to_string();

    let (status_code, status_text, body) = route(&method, &path);
    let response = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status_code,
        status_text,
        body.len(),
        body
    );
    socket.write_all(response.as_bytes()).await?;

    let duration = start.elapsed();
    info!("{}", format_request_log(&method, &path, status_code, duration));

// Start API server (placeholder implementation)
    info!("API service started successfully");

    // Keep the service running
    tokio::signal::ctrl_c().await?;
    info!("Shutting down API service");
    Ok(())
}

fn route(method: &str, path: &str) -> (u16, &'static str, String) {
    match (method, path) {
        ("GET", "/health") => (200, "OK", "{\"status\":\"ok\"}".to_string()),
        _ => (404, "Not Found", "{\"error\":\"not_found\"}".to_string()),
    }
}

fn format_request_log(method: &str, path: &str, status: u16, duration: std::time::Duration) -> String {
    format!(
        "request method={} path={} status={} duration_ms={}",
        method,
        path,
        status,
        duration.as_millis()
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::time::Duration;
    use std::io;
    use std::sync::{Arc, Mutex};

    impl log::Log for CaptureLogger {
        fn enabled(&self, metadata: &log::Metadata) -> bool {
            metadata.level() <= log::Level::Error
        }
        fn log(&self, record: &log::Record) {
            if self.enabled(record.metadata()) {
                let mut buf = self.buf.lock().unwrap();
                use std::io::Write;
                let _ = writeln!(buf, "{}", record.args());
            }
        }
        fn flush(&self) {}
    }

    struct CaptureLogger {
        buf: Arc<Mutex<Vec<u8>>>,
    }

    static TEST_LOGGER_ONCE: Once = Once::new();
    static TEST_LOG_BUF: std::sync::OnceLock<Arc<Mutex<Vec<u8>>>> = std::sync::OnceLock::new();

    fn init_test_logger() -> Arc<Mutex<Vec<u8>>> {
        let buf = TEST_LOG_BUF
            .get_or_init(|| Arc::new(Mutex::new(Vec::new())))
            .clone();
        TEST_LOGGER_ONCE.call_once(|| {
            let logger = CaptureLogger { buf: buf.clone() };
            // Ignore error if a logger was already set by another test binary.
            let _ = log::set_logger(Box::leak(Box::new(logger)));
            log::set_max_level(log::LevelFilter::Error);
        });
        buf
    }

    #[tokio::test]
    async fn test_startup_validation_success() {
env::set_var(
            "CONTRACT_IDS",
            "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA,CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
        );

        let contract_ids = env::var("CONTRACT_IDS")
            .unwrap()
            .split(',')
            .map(|id| id.trim().to_string())
            .collect::<Vec<_>>();
        assert!(lumenqraph_core::validate_contract_ids(&contract_ids).is_ok());
env::remove_var("CONTRACT_IDS");
    }

    #[tokio::test]
    async fn test_startup_validation_failure() {
env::set_var(
            "CONTRACT_IDS",
            "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA,INVALID_ID",
        );

        let contract_ids = env::var("CONTRACT_IDS")
            .unwrap()
            .split(',')
            .map(|id| id.trim().to_string())
            .collect::<Vec<_>>();
        assert!(lumenqraph_core::validate_contract_ids(&contract_ids).is_err());
env::remove_var("CONTRACT_IDS");
    }
#[test]
    fn test_request_log_format() {
        let line = format_request_log("GET", "/health", 200, Duration::from_millis(12));
        assert!(line.contains("method=GET"));
        assert!(line.contains("path=/health"));
        assert!(line.contains("status=200"));
        assert!(line.contains("duration_ms=12"));
    }

    #[test]
    fn test_route_health() {
        let (status, _, body) = route("GET", "/health");
        assert_eq!(status, 200);
        assert!(body.contains("ok"));
    }

    #[test]
    fn test_route_not_found() {
        let (status, _, _) = route("GET", "/missing");
        assert_eq!(status, 404);
    }

    #[test]
    fn panic_hook_logs_request_path_and_id() {
        let buf = init_test_logger();
        {
            let mut guard = buf.lock().unwrap();
            guard.clear();
        }
        install_panic_hook();

        let result = panic::catch_unwind(|| {
            run_with_request_context("GET", "/healthz", |_ctx| {
                panic!("boom");
            });
        });
        assert!(result.is_err());

        let logged = String::from_utf8(buf.lock().unwrap().clone()).unwrap();
        assert!(logged.contains("request_id="), "log missing request id: {logged}");
        assert!(logged.contains("method=GET"), "log missing method: {logged}");
        assert!(logged.contains("path=/healthz"), "log missing path: {logged}");
        assert!(logged.contains("boom"), "log missing panic message: {logged}");
    }
}
