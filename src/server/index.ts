import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createRepository } from './db/index.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const repo = await createRepository(config);
  const app = await buildApp(config, repo);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Shutting down gracefully...');
    try {
      await app.close();
      await repo.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: config.host, port: config.port });

  app.log.info(
    {
      url: `http://${config.host === '0.0.0.0' ? '127.0.0.1' : config.host}:${config.port}`,
      mode: config.mpesa.isDemoMode ? 'DEMO' : `LIVE:${config.mpesa.env}`,
      database: repo.driver,
      serveStatic: config.serveStatic,
      webhookEnabled: config.webhook.enabled,
    },
    `${config.branding.name} M-Pesa Server ready`,
  );
}

main().catch((err) => {
  console.error('[Fatal Startup Error]', err);
  process.exit(1);
});
