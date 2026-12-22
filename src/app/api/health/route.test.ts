import { describe, it, expect, vi, beforeEach } from 'vitest';

const checkDatabase = vi.fn();
const checkRedis = vi.fn();

vi.mock('@/lib/health', () => ({
  checkDatabase: (...args: unknown[]) => checkDatabase(...args),
  checkRedis: (...args: unknown[]) => checkRedis(...args),
}));

import { GET } from './route';

describe('GET /api/health', () => {
  beforeEach(() => {
    checkDatabase.mockReset();
    checkRedis.mockReset();
  });

  it('returns 200 when all dependencies are healthy', async () => {
    checkDatabase.mockResolvedValue({ status: 'healthy' });
    checkRedis.mockResolvedValue({ status: 'healthy' });

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.status).toBe('healthy');
  });

  it('returns 503 when a dependency is degraded', async () => {
    checkDatabase.mockResolvedValue({ status: 'healthy' });
    checkRedis.mockResolvedValue({ status: 'degraded' });

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.status).toBe('degraded');
  });

  it('returns 503 when a dependency is unhealthy', async () => {
    checkDatabase.mockResolvedValue({ status: 'unhealthy' });
    checkRedis.mockResolvedValue({ status: 'healthy' });

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.status).toBe('unhealthy');
  });

  it('returns Prometheus-style metrics when the metrics branch is requested', async () => {
    checkDatabase.mockResolvedValue({ status: 'healthy' });
    checkRedis.mockResolvedValue({ status: 'healthy' });

    const res = await GET(
      new Request('http://localhost/api/health?format=metrics'),
    );
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(body).toContain('health_requests_total');
    expect(body).toContain('health_errors_total');
    expect(body).toContain('health_dependency_status');
    expect(body).toContain('dependency="database"');
    expect(body).toContain('dependency="redis"');
  });

  it('increments request and error counters across health requests', async () => {
    checkDatabase.mockResolvedValue({ status: 'healthy' });
    checkRedis.mockResolvedValue({ status: 'healthy' });

    await GET();
    await GET();

    checkDatabase.mockResolvedValue({ status: 'unhealthy' });
    await GET();

    const res = await GET(
      new Request('http://localhost/api/health?format=metrics'),
    );
    const body = await res.text();

    const requestsMatch = body.match(/^health_requests_total (\d+)$/m);
    const errorsMatch = body.match(/^health_errors_total (\d+)$/m);

    expect(requestsMatch).not.toBeNull();
    expect(errorsMatch).not.toBeNull();
    expect(Number(requestsMatch?.[1])).toBeGreaterThanOrEqual(4);
    expect(Number(errorsMatch?.[1])).toBeGreaterThanOrEqual(1);
  });
});