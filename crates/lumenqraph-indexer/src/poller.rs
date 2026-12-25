use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use log::{error, warn, info, debug};
use prometheus::{register_gauge, Gauge};
use tokio::time::sleep;
use tracing::error as tracing_error;

use crate::config::Config;

lazy_static::lazy_static! {
    static ref CONSECUTIVE_ERRORS_GAUGE: Gauge = register_gauge!(
        "lumenqraph_consecutive_errors",
        "Number of consecutive errors in the indexer polling loop"
    ).unwrap();
}

const DEFAULT_PAGE_SIZE: u64 = 100;

pub struct Poller {
    config: Config,
    consecutive_errors: Arc<AtomicU32>,
    last_success: Option<Instant>,
    current_backoff: Duration,
    in_circuit_breaker: bool,
    poll_cycle: u64,
    cursor: u64,
    page_size: u64,
}

impl Poller {
    pub fn new(config: Config) -> Self {
        Self {
            config,
            consecutive_errors: Arc::new(AtomicU32::new(0)),
            last_success: None,
            current_backoff: Duration::from_secs(1),
            in_circuit_breaker: false,
            poll_cycle: 0,
            cursor: 0,
            page_size: DEFAULT_PAGE_SIZE,
        }
    }

    pub fn with_cursor(mut self, cursor: u64) -> Self {
        self.cursor = cursor;
        self
    }

    pub fn cursor(&self) -> u64 {
        self.cursor
    }

    pub async fn run(&mut self) -> Result<(), PollerError> {
        info!("Starting indexer polling loop with circuit breaker (max consecutive errors: {})", 
              self.config.max_consecutive_errors);

        loop {
            self.poll_cycle += 1;
            let cycle = self.poll_cycle;
            match self.poll_once().await {
                Ok(()) => {
                    self.on_success(cycle);
                }
                Err(e) => {
                    self.on_error(cycle, &e).await;
                }
            }

            // Sleep before next iteration
            let sleep_duration = if self.in_circuit_breaker {
                self.config.circuit_breaker_interval
            } else {
                self.current_backoff
            };

            debug!("Sleeping for {:?} before next poll", sleep_duration);
            sleep(sleep_duration).await;
        }
    }

    async fn poll_once(&mut self) -> Result<(), PollerError> {
        let start = self.cursor;
        let end = self.cursor.saturating_add(self.page_size.saturating_sub(1));

        let result = self.fetch_horizon_range(start, end).await;
        match result {
            Ok(events) => {
                // Distinguish a successful fetch (possibly empty page) from a fetch failure.
                // Only advance the cursor after a successful fetch.
                if events.is_empty() {
                    debug!("No events in ledger range {}-{}", start, end);
                } else {
                    info!("Fetched {} events for ledger range {}-{}", events.len(), start, end);
                }
                self.cursor = end.saturating_add(1);
                Ok(())
            }
            Err(e @ PollerError::HorizonFetch { .. }) => {
                // Do NOT advance cursor on fetch failure. Log range and back off.
                warn!("Horizon fetch failed for ledger range {}-{}: {}", start, end, e);
                self.apply_backoff();
                Err(e)
            }
            Err(e) => Err(e),
        }
    }

    /// Fetches a ledger range from Horizon. Returns an empty vector for an empty page.
    /// Transport/request failures must return `PollerError::HorizonFetch` so the caller
    /// can keep the cursor unchanged and retry the same range.
    async fn fetch_horizon_range(&self, start: u64, end: u64) -> Result<Vec<String>, PollerError> {
        // Placeholder implementation
        if std::env::var("SIMULATE_RPC_FAILURE").is_ok() {
            return Err(PollerError::HorizonFetch {
                range_start: start,
                range_end: end,
                reason: "Simulated RPC failure".to_string(),
            });
        }
        Ok(vec![])
    }

    /// Public/testable tick: fetches the next range and advances cursor only on success.
    pub async fn tick_with_fetch<F, Fut>(&mut self, fetch: F) -> Result<Vec<String>, PollerError>
    where
        F: FnOnce(u64, u64) -> Fut,
        Fut: std::future::Future<Output = Result<Vec<String>, PollerError>>,
    {
        let start = self.cursor;
        let end = self.cursor.saturating_add(self.page_size.saturating_sub(1));
        match fetch(start, end).await {
            Ok(events) => {
                // Successful fetch (empty or not): advance cursor.
                self.cursor = end.saturating_add(1);
                self.on_success();
                Ok(events)
            }
            Err(e @ PollerError::HorizonFetch { .. }) => {
                // Fetch failure: do not advance cursor, log range, bounded backoff.
                warn!("Horizon fetch failed for ledger range {}-{}: {}", start, end, e);
                self.on_error(&e).await;
                Err(e)
            }
            Err(e) => {
                self.on_error(&e).await;
                Err(e)
            }
        }
    }

/// Fetch a page from Horizon, logging any failure with the cursor/page token
    /// being fetched so an operator can resume from it. Retry behaviour is
    /// unchanged: on failure the loop simply continues as before.
    async fn fetch_horizon_page<F, T, E>(&self, cursor: &str, fetch: F) -> Option<T>
    where
        F: FnOnce(&str) -> Result<T, E>,
        E: std::fmt::Display,
    {
        match fetch(cursor) {
            Ok(page) => Some(page),
            Err(err) => {
                tracing_error!(
                    cursor = %cursor,
                    error = %err,
                    "Horizon page fetch failed; continuing polling loop"
                );
                None
            }
        }
    }

    fn on_success(&mut self, cycle: u64) {
        let previous_errors = self.consecutive_errors.swap(0, Ordering::Relaxed);

        if previous_errors > 0 {
            info!(
                "Poll cycle {} recovered after {} consecutive errors",
                cycle, previous_errors
            );
        } else {
            debug!("Poll cycle {} completed successfully with no new errors", cycle);
        }

        if self.in_circuit_breaker {
            info!("Circuit breaker reset - returning to normal polling");
            self.in_circuit_breaker = false;
        }

        self.last_success = Some(Instant::now());
        self.current_backoff = Duration::from_secs(1); // Reset backoff
        
        // Update Prometheus metric
        CONSECUTIVE_ERRORS_GAUGE.set(0.0);
    }

    async fn on_error(&mut self, cycle: u64, error: &PollerError) {
        let error_count = self.consecutive_errors.fetch_add(1, Ordering::Relaxed) + 1;

        error!(
            "Poll cycle {} failed (consecutive_error={}): {}",
            cycle, error_count, error
        );
        
        // Update Prometheus metric
        CONSECUTIVE_ERRORS_GAUGE.set(error_count as f64);
        
        // Increment database error counter (placeholder)
        self.increment_errors_total().await;
        
        // Check if we should enter circuit breaker mode
        if error_count >= self.config.max_consecutive_errors && !self.in_circuit_breaker {
            self.enter_circuit_breaker();
        }
        
        // Apply exponential backoff if not in circuit breaker mode
        if !self.in_circuit_breaker {
            self.apply_backoff();
        }
    }

    fn enter_circuit_breaker(&mut self) {
        error!(
            "Entering circuit breaker mode after {} consecutive failures. \
             Will retry every {:?} instead of exponential backoff.",
            self.config.max_consecutive_errors,
            self.config.circuit_breaker_interval
        );
        
        self.in_circuit_breaker = true;
    }

    fn apply_backoff(&mut self) {
        self.current_backoff = std::cmp::min(
            self.current_backoff.saturating_mul(2),
            self.config.max_backoff
        );
        
        warn!("Applying exponential backoff: {:?}", self.current_backoff);
    }

    async fn increment_errors_total(&self) {
        // Placeholder for database error counter increment
        // In a real implementation, this would increment a counter in the database
        debug!("Incrementing errors_total counter in database");
    }

    pub fn get_consecutive_errors(&self) -> u32 {
        self.consecutive_errors.load(Ordering::Relaxed)
    }

    pub fn is_in_circuit_breaker(&self) -> bool {
        self.in_circuit_breaker
    }
}

#[derive(Debug, thiserror::Error)]
pub enum PollerError {
    #[error("RPC failure: {0}")]
    RpcFailure(String),
    
    #[error("Database error: {0}")]
    DatabaseError(String),
    
    #[error("Network error: {0}")]
    NetworkError(String),

    #[error("Horizon fetch failed for ledger range {range_start}-{range_end}: {reason}")]
    HorizonFetch {
        range_start: u64,
        range_end: u64,
        reason: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_config() -> Config {
        Config {
            max_consecutive_errors: 3,
            circuit_breaker_interval: Duration::from_millis(100),
            contract_ids: vec!["CTEST123".to_string()],
            rpc_url: "http://localhost".to_string(),
            polling_interval: Duration::from_millis(50),
            max_backoff: Duration::from_secs(1),
        }
    }

    #[tokio::test]
    async fn test_circuit_breaker_activation() {
        let mut poller = Poller::new(test_config());

        // Simulate 3 consecutive errors
        for i in 1..=3 {
            poller.on_error(i, &PollerError::RpcFailure("test".to_string())).await;
        }

        assert!(poller.is_in_circuit_breaker());
        assert_eq!(poller.get_consecutive_errors(), 3);
    }

    #[tokio::test]
    async fn test_circuit_breaker_reset() {
        let mut poller = Poller::new(Config {
            max_consecutive_errors: 2,
            circuit_breaker_interval: Duration::from_millis(100),
            contract_ids: vec!["CTEST123".to_string()],
            rpc_url: "http://localhost".to_string(),
            polling_interval: Duration::from_millis(50),
            max_backoff: Duration::from_secs(1),
        });

        // Enter circuit breaker mode
        for i in 1..=2 {
            poller.on_error(i, &PollerError::RpcFailure("test".to_string())).await;
        }
        assert!(poller.is_in_circuit_breaker());

        // Successful poll should reset circuit breaker
        poller.on_success(3);
        assert!(!poller.is_in_circuit_breaker());
        assert_eq!(poller.get_consecutive_errors(), 0);
    }
#[tokio::test]
    async fn test_failing_fetch_leaves_cursor_unchanged() {
        let mut poller = Poller::new(test_config()).with_cursor(500);
        let before = poller.cursor();

        let err = poller
            .tick_with_fetch(|start, end| async move {
                Err(PollerError::HorizonFetch {
                    range_start: start,
                    range_end: end,
                    reason: "transient outage".to_string(),
                })
            })
            .await
            .expect_err("fetch failure should error");

        assert_eq!(poller.cursor(), before, "cursor must not advance on fetch failure");
        match err {
            PollerError::HorizonFetch { range_start, range_end, .. } => {
                assert_eq!(range_start, 500);
                assert_eq!(range_end, 599);
            }
            other => panic!("expected HorizonFetch, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn test_horizon_page_fetch_failure_is_logged() {
        use std::io::Write;
        use std::sync::Mutex;

        #[derive(Clone, Default)]
        struct BufferWriter(Arc<Mutex<Vec<u8>>>);

        impl Write for BufferWriter {
            fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(buf);
                Ok(buf.len())
            }

            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for BufferWriter {
            type Writer = BufferWriter;

            fn make_writer(&'a self) -> Self::Writer {
                self.clone()
            }
        }

        let buffer = BufferWriter::default();
        let subscriber = tracing_subscriber::fmt()
            .with_writer(buffer.clone())
            .with_ansi(false)
            .with_max_level(tracing::Level::ERROR)
            .finish();

        let _guard = tracing::subscriber::set_default(subscriber);

        let config = Config {
            max_consecutive_errors: 3,
            circuit_breaker_interval: Duration::from_millis(100),
            contract_ids: vec!["CTEST123".to_string()],
            rpc_url: "http://localhost".to_string(),
            polling_interval: Duration::from_millis(50),
            max_backoff: Duration::from_secs(1),
        };

        let poller = Poller::new(config);

        // Failing Horizon stub
        let result: Option<u32> = poller
            .fetch_horizon_page("cursor-12345", |_cursor| {
                Err::<u32, &str>("horizon unavailable")
            })
            .await;

        assert!(result.is_none());

        let output = String::from_utf8(buffer.0.lock().unwrap().clone()).unwrap();
        assert!(
            output.contains("cursor-12345"),
            "expected cursor in log output, got: {output}"
        );
        assert!(
            output.contains("horizon unavailable"),
            "expected error in log output, got: {output}"
        );
        assert!(
            output.contains("Horizon page fetch failed"),
            "expected failure message in log output, got: {output}"
        );
    }
}
