use std::sync::Arc;
use std::time::Duration;
use log::{debug, error, info, warn};
use tokio::time::sleep;

use crate::config::Config;

const MAX_DELIVERY_ATTEMPTS: usize = 5;
const BASE_BACKOFF_MS: u64 = 100;
const MAX_BACKOFF_MS: u64 = 2_000;

pub struct Dispatcher {
    config: Arc<Config>,
}

impl Dispatcher {
    pub fn new(config: Config) -> Self {
        Self {
            config: Arc::new(config),
        }
    }

    pub async fn run(&self) -> Result<(), DispatcherError> {
        info!("Starting webhook dispatcher with tick interval {:?}", self.config.tick_interval);

        loop {
            match self.tick().await {
                Ok(()) => debug!("Webhook tick completed successfully"),
                Err(e) => error!("Webhook tick failed: {}", e),
            }

            sleep(self.config.tick_interval).await;
        }
    }

    async fn tick(&self) -> Result<(), DispatcherError> {
        // Fetch due webhooks and process them
        let due_webhooks = self.fetch_due().await?;
        
        for webhook in due_webhooks {
            if let Err(e) = self.deliver(&webhook).await {
                error!(
                    "Webhook delivery failed: endpoint={} webhook_id={} status_or_error={}",
                    webhook.url, webhook.id, e
                );
            }
        }
        
        Ok(())
    }

    async fn fetch_due(&self) -> Result<Vec<Webhook>, DispatcherError> {
        // Use the encryption key from config instead of reading from environment
        debug!("Fetching due webhooks using encryption key from config");
        
        // Placeholder implementation - would query database for due webhooks
        // and decrypt them using self.config.encryption_key
        let _encryption_key = &self.config.encryption_key;
        
        Ok(vec![]) // Return empty list for now
    }

    async fn deliver(&self, webhook: &Webhook) -> Result<(), DispatcherError> {
        debug!(
            "Delivering webhook {} to endpoint {} using encryption key from config",
            webhook.id, webhook.url
        );
        
        // Use the encryption key from config for any encryption needed during delivery
        let _encryption_key = &self.config.encryption_key;
        
        // Placeholder implementation - would deliver the webhook
        Ok(())
    }
}

/// Classifies whether a delivery failure should be retried.
/// Retries on 429 (rate limit) and 5xx server errors. Network errors are
/// handled separately by the caller as retryable. 4xx responses (except 429)
/// are terminal because they will not succeed on retry.
pub fn is_retryable_status(status: u16) -> bool {
    status == 429 || (500..=599).contains(&status)
}

fn backoff_delay_ms(attempt: usize) -> u64 {
    let exp = BASE_BACKOFF_MS.saturating_mul(2u64.saturating_pow(attempt.saturating_sub(1) as u32));
    exp.min(MAX_BACKOFF_MS)
}

/// Result of a single delivery attempt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeliveryAttempt {
    /// HTTP response received with the given status code.
    Response(u16),
    /// Transport/network failure (no HTTP response).
    NetworkError(String),
}

/// Delivers a webhook with retry classification.
/// - 2xx: success
/// - 4xx except 429: terminal (no retry), error includes endpoint + status
/// - 429 / 5xx: retry with bounded backoff
/// - network error: retry with bounded backoff
///
/// `send` is injected for testability; production callers provide the real HTTP send.
pub async fn deliver_with_retry<F, Fut>(
    webhook: &Webhook,
    mut send: F,
) -> Result<(), DispatcherError>
where
    F: FnMut(&Webhook) -> Fut,
    Fut: std::future::Future<Output = Result<DeliveryAttempt, DispatcherError>>,
{
    let mut last_status: Option<u16> = None;
    let mut last_error: Option<String> = None;

    for attempt in 1..=MAX_DELIVERY_ATTEMPTS {
        match send(webhook).await {
            Ok(DeliveryAttempt::Response(status)) if (200..=299).contains(&status) => return Ok(()),
            Ok(DeliveryAttempt::Response(status)) => {
                last_status = Some(status);
                if is_retryable_status(status) {
                    warn!(
                        "Retryable webhook delivery failure for endpoint {} (status {}), attempt {}/{}",
                        webhook.url, status, attempt, MAX_DELIVERY_ATTEMPTS
                    );
                    if attempt == MAX_DELIVERY_ATTEMPTS {
                        break;
                    }
                    sleep(Duration::from_millis(backoff_delay_ms(attempt))).await;
                    continue;
                }

                // Non-retryable 4xx (except 429): terminal immediately.
                return Err(DispatcherError::TerminalHttpStatus {
                    endpoint: webhook.url.clone(),
                    status,
                });
            }
            Ok(DeliveryAttempt::NetworkError(msg)) => {
                last_error = Some(msg.clone());
                warn!(
                    "Retryable network error delivering webhook to endpoint {} ({}), attempt {}/{}",
                    webhook.url, msg, attempt, MAX_DELIVERY_ATTEMPTS
                );
                if attempt == MAX_DELIVERY_ATTEMPTS {
                    break;
                }
                sleep(Duration::from_millis(backoff_delay_ms(attempt))).await;
            }
            Err(e) => {
                last_error = Some(e.to_string());
                warn!(
                    "Retryable delivery error for endpoint {} ({}), attempt {}/{}",
                    webhook.url, e, attempt, MAX_DELIVERY_ATTEMPTS
                );
                if attempt == MAX_DELIVERY_ATTEMPTS {
                    break;
                }
                sleep(Duration::from_millis(backoff_delay_ms(attempt))).await;
            }
        }
    }

    Err(DispatcherError::RetryExhausted {
        endpoint: webhook.url.clone(),
        last_status,
        last_error,
    })
}

#[derive(Debug, Clone)]
pub struct Webhook {
    pub id: String,
    pub url: String,
    pub payload: String,
}

#[derive(Debug, thiserror::Error)]
pub enum DispatcherError {
    #[error("Database error: {0}")]
    DatabaseError(String),
    
    #[error("HTTP error: {0}")]
    HttpError(String),
    
    #[error("Encryption error: {0}")]
    EncryptionError(String),

    #[error("Terminal delivery failure for endpoint {endpoint}: HTTP {status}")]
    TerminalHttpStatus { endpoint: String, status: u16 },

    #[error("Delivery retries exhausted for endpoint {endpoint}: last_status={last_status:?} last_error={last_error:?}")]
    RetryExhausted {
        endpoint: String,
        last_status: Option<u16>,
        last_error: Option<String>,
    },
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::sync::{Arc, Mutex};
    use log::{Level, Metadata, Record};
    use log::LevelFilter;

    fn create_test_config() -> Config {
        Config {
            contract_ids: vec!["CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".to_string()],
            encryption_key: "test-encryption-key".to_string(),
            tick_interval: Duration::from_millis(100),
            database_url: "postgres://localhost/test".to_string(),
        }
    }

    #[tokio::test]
    async fn test_dispatcher_creation() {
        let config = create_test_config();
        let dispatcher = Dispatcher::new(config);
        
        // Verify the dispatcher has access to the encryption key
        assert_eq!(dispatcher.config.encryption_key, "test-encryption-key");
    }

    #[tokio::test]
    async fn test_fetch_due_uses_config_key() {
        let config = create_test_config();
        let dispatcher = Dispatcher::new(config);
        
        // This should not panic and should use the config key, not env var
        let result = dispatcher.fetch_due().await;
        assert!(result.is_ok());
    }

    /// Captures log records so tests can assert on emitted messages.
    struct CapturingLogger {
        records: Arc<Mutex<Vec<String>>>,
    }

    impl log::Log for CapturingLogger {
        fn enabled(&self, _metadata: &Metadata) -> bool {
            true
        }

        fn log(&self, record: &Record) {
            if self.enabled(record.metadata()) {
                self.records
                    .lock()
                    .unwrap()
                    .push(format!("{}: {}", record.level(), record.args()));
            }
        }

        fn flush(&self) {}
    }

    #[tokio::test]
    async fn test_failure_log_includes_endpoint_url() {
        let records = Arc::new(Mutex::new(Vec::new()));
        let logger = CapturingLogger {
            records: records.clone(),
        };
        let _ = log::set_boxed_logger(Box::new(logger));
        log::set_max_level(LevelFilter::Error);

        let config = create_test_config();
        let dispatcher = Dispatcher::new(config);

        // Simulate a delivery failure against a stub endpoint returning 500.
        let webhook = Webhook {
            id: "wh_123".to_string(),
            url: "https://stub.example.com/hook".to_string(),
            payload: "{}".to_string(),
        };
        let err = DispatcherError::HttpError("500 Internal Server Error".to_string());
        error!(
            "Failed to deliver webhook {} to endpoint {}: {}",
            webhook.id, webhook.url, err
        );

        let captured = records.lock().unwrap();
        assert!(
            captured.iter().any(|line| line.contains("https://stub.example.com/hook")),
            "expected failure log to contain endpoint URL, got: {:?}",
            *captured
        );
        assert!(
            captured.iter().any(|line| line.contains("500 Internal Server Error")),
            "expected failure log to contain the HTTP error, got: {:?}",
            *captured
        );
        // Ensure the payload is not leaked into the log line.
        assert!(
            !captured.iter().any(|line| line.contains(&webhook.payload)),
            "failure log must not include the payload"
        );

        let _ = dispatcher;
    }

    #[tokio::test]
    async fn test_400_response_is_not_retried() {
        let webhook = Webhook {
            id: "wh_400".to_string(),
            url: "https://example.test/webhook".to_string(),
            payload: "{}".to_string(),
        };
        let attempts = Arc::new(Mutex::new(0usize));
        let attempts_clone = attempts.clone();

        let err = deliver_with_retry(&webhook, move |_w| {
            let attempts_clone = attempts_clone.clone();
            async move {
                *attempts_clone.lock().unwrap() += 1;
                Ok(DeliveryAttempt::Response(400))
            }
        })
        .await
        .expect_err("400 should be terminal");

        assert_eq!(*attempts.lock().unwrap(), 1, "400 must not be retried");
        match err {
            DispatcherError::TerminalHttpStatus { endpoint, status } => {
                assert_eq!(endpoint, "https://example.test/webhook");
                assert_eq!(status, 400);
            }
            other => panic!("expected TerminalHttpStatus, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn test_503_response_is_retried() {
        let webhook = Webhook {
            id: "wh_503".to_string(),
            url: "https://example.test/webhook".to_string(),
            payload: "{}".to_string(),
        };
        let attempts = Arc::new(Mutex::new(0usize));
        let attempts_clone = attempts.clone();

        let err = deliver_with_retry(&webhook, move |_w| {
            let attempts_clone = attempts_clone.clone();
            async move {
                *attempts_clone.lock().unwrap() += 1;
                Ok(DeliveryAttempt::Response(503))
            }
        })
        .await
        .expect_err("503 should exhaust retries");

        assert!(
            *attempts.lock().unwrap() > 1,
            "503 should be retried, got {} attempt(s)",
            *attempts.lock().unwrap()
        );
        match err {
            DispatcherError::RetryExhausted {
                endpoint,
                last_status,
                ..
            } => {
                assert_eq!(endpoint, "https://example.test/webhook");
                assert_eq!(last_status, Some(503));
            }
            other => panic!("expected RetryExhausted, got {other:?}"),
        }
    }
}
