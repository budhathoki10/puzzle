import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './app';
import { readConfig } from './config';
import { createProvider } from './providers/registry';
import { PuzzleService } from './service';
import { RunStore } from './store';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
const config = readConfig(process.env), service = new PuzzleService(config, createProvider(config), new RunStore(path.resolve(root, process.env.RUNS_DIR || 'runs')), line => console.log(line));
const api = createApi(service, line => console.log(line));
const dev = process.argv.includes('--dev'), port = Number(process.env.PORT || 8787), host = process.env.HOST || '127.0.0.1';
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
async function main() {
  // Discovery is fresh for every process start; nothing persists CLI readiness.
  // selection() independently checks again before every solve and benchmark puzzle.
  const connections = await service.connections.list(true);
  console.log(`CLI check: ${connections.filter(connection => connection.id.endsWith('-cli')).map(connection => `${connection.label}: ${connection.ready ? 'signed in' : 'unavailable'}`).join('; ')}. Rechecked before each puzzle attempt.`);
  let fallback: (req: IncomingMessage, res: ServerResponse) => void;
  let closeVite: (() => Promise<void>) | undefined;
  if (dev) {
    const { createServer: createVite } = await import('vite');
    const vite = await createVite({ configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true }, appType: 'spa' });
    fallback = (req, res) => vite.middlewares(req, res); closeVite = () => vite.close();
  } else {
    const dist = path.join(root, 'dist');
    if (!existsSync(path.join(dist, 'index.html'))) throw new Error('Run npm run build before npm start');
    fallback = (req, res) => {
      if (!['GET', 'HEAD'].includes(req.method ?? '')) { res.writeHead(405).end(); return; }
      let pathname: string;
      try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname); } catch { res.writeHead(400).end(); return; }
      let file = path.resolve(dist, `.${pathname}`);
      if (file !== dist && !file.startsWith(dist + path.sep)) { res.writeHead(403).end(); return; }
      if (!existsSync(file) || statSync(file).isDirectory()) {
        if (path.extname(pathname)) { res.writeHead(404).end(); return; }
        file = path.join(dist, 'index.html');
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': path.extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = createReadStream(file); stream.on('error', () => res.destroy()); stream.pipe(res);
    };
  }
  const server = createServer((req, res) => { void api(req, res, () => fallback(req, res)).catch(() => { if (!res.headersSent) res.writeHead(500).end(); }); });
  server.requestTimeout = 15000;
  server.listen(port, host, () => console.log(`AI Solves the 8-Puzzle: http://${host}:${port} (${dev ? 'development' : 'production'}; select your AI model in the UI)`));
  let closing = false;
  const close = async () => { if (closing) return; closing = true; await service.shutdown(); await closeVite?.(); server.close(() => process.exit(0)); };
  process.on('SIGINT', () => { void close(); }); process.on('SIGTERM', () => { void close(); });
}
main().catch(error => { console.error(error instanceof Error ? error.message : 'Startup failed'); process.exit(1); });
