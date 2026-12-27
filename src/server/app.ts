import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';
import type { PaymentRepository } from './db/types.js';
import { DarajaClient } from './mpesa/client.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerPublicRoutes } from './routes/public.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function buildApp(config: AppConfig, repo: PaymentRepository): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: config.trustProxy,
    logger:
      config.logLevel === 'silent'
        ? false
        : {
            level: config.logLevel,
            transport:
              config.nodeEnv === 'development'
                ? {
                    target: 'pino-pretty',
                    options: { colorize: true, translateTime: 'SYS:HH:MM:ss' },
                  }
                : undefined,
          },
  });

  await app.register(fastifyHelmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(fastifyCors, {
    origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
    credentials: true,
  });

  await app.register(fastifyCookie);

  await app.register(fastifyRateLimit, {
    max: config.rateLimitMax,
    timeWindow: '1 minute',
    allowList: (req) => req.url.startsWith('/api/health') || req.url === '/api/mpesa/callback',
  });

  const daraja = new DarajaClient(config.mpesa);

  await registerHealthRoutes(app, config, repo);
  await registerPublicRoutes(app, config, repo, daraja);
  await registerAdminRoutes(app, config, repo);

  // Serve built React SPA when present and SERVE_STATIC=true
  if (config.serveStatic) {
    const clientDir = path.resolve(__dirname, '../client');
    if (fs.existsSync(clientDir)) {
      await app.register(fastifyStatic, {
        root: clientDir,
        prefix: '/',
        wildcard: false,
      });

      app.setNotFoundHandler(async (req, reply) => {
        if (req.url.startsWith('/api/')) {
          return reply.code(404).send({ error: 'API endpoint not found.' });
        }
        return reply.sendFile('index.html');
      });
    } else {
      app.setNotFoundHandler(async (req, reply) => {
        return reply.code(404).send({
          error: req.url.startsWith('/api/')
            ? 'API endpoint not found.'
            : 'Frontend build not found. Run `npm run build` first.',
        });
      });
    }
  } else {
    app.setNotFoundHandler(async (_req, reply) => {
      return reply.code(404).send({ error: 'Not found.' });
    });
  }

  return app;
}
