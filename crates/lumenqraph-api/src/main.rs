use std::env;
use std::time::Instant;

use log::{error, info};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    env_logger::init();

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

    #[tokio::test]
    async fn test_startup_validation_success() {
        let contract_ids = vec![
            "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".to_string(),
            "CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB".to_string(),
        ];
        assert!(lumenqraph_core::validate_contract_ids(&contract_ids).is_ok());
    }

    #[tokio::test]
    async fn test_startup_validation_failure() {
        let contract_ids = vec![
            "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".to_string(),
            "INVALID_ID".to_string(),
        ];
        assert!(lumenqraph_core::validate_contract_ids(&contract_ids).is_err());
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
}
