import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { PaymentRepository } from '../db/types.js';

export async function registerHealthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  repo: PaymentRepository,
): Promise<void> {
  app.get('/api/health/live', async (_req, reply) => {
    return reply.send({ ok: true, status: 'alive', uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/api/health/ready', async (_req, reply) => {
    try {
      await repo.ping();
      return reply.send({ ok: true, status: 'ready', database: repo.driver });
    } catch (err) {
      app.log.error({ err }, 'Readiness DB ping failed');
      return reply.code(503).send({ ok: false, status: 'degraded', database: repo.driver });
    }
  });

  app.get('/api/health', async (_req, reply) => {
    let dbOk = true;
    try {
      await repo.ping();
    } catch {
      dbOk = false;
    }

    return reply.code(dbOk ? 200 : 503).send({
      ok: dbOk,
      version: '2.0.0',
      mode: config.mpesa.isDemoMode ? 'demo' : 'live',
      env: config.mpesa.env,
      database: {
        driver: repo.driver,
        ok: dbOk,
      },
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });
}
