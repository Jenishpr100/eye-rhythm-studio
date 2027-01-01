#!/usr/bin/env node
/**
 * Serves the built app (dist/) to this computer and your local network.
 *
 *   node server.mjs            http on localhost and 192.168.x.x, plus https for video export
 *   node server.mjs --share    also a public https link anyone on the internet can open
 *
 * PORT and HTTPS_PORT change the ports (defaults 5173 and 5443).
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, 'dist');
const share = process.argv.includes('--share');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm',
};

/** IPv4 addresses other devices can use, home-router ones first. */
const lanAddresses = () =>
  Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => i.address)
    .sort((a, b) => Number(b.startsWith('192.168.')) - Number(a.startsWith('192.168.')));

let httpsPort = null;

/** Read-only: only files inside dist/ are ever sent. */
async function handle(request, response) {
  const fail = (status, text) => response.writeHead(status, { 'Content-Type': 'text/plain' }).end(text);
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405, 'Method not allowed');
  let path;
  try {
    path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    return fail(400, 'Bad request');
  }
  const file = resolve(root, `.${path === '/' ? '/index.html' : path}`);
  if (path.includes('\0') || !file.startsWith(root + sep)) return fail(404, 'Not found');
  let body;
  try {
    body = await readFile(file);
  } catch {
    return fail(404, 'Not found');
  }
  const page = file === join(root, 'index.html');
  // Tells the page where the secure address is, for video export from other devices.
  if (page && httpsPort) body = Buffer.from(body.toString().replace('</title>', `</title>\n    <meta name="suite-https-port" content="${httpsPort}">`));
  response.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': page ? 'no-cache' : 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

/** Listen on the first free port from `from` upwards, on every network interface. */
function listen(server, from) {
  return new Promise((done, failed) => {
    const attempt = (port) => {
      const onError = (error) => {
        server.off('listening', onListening);
        if (error.code === 'EADDRINUSE' && port < from + 20) attempt(port + 1);
        else failed(error);
      };
      const onListening = () => {
        server.off('error', onError);
        done(port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port);
    };
    attempt(from);
  });
}

/** A self-signed certificate, kept in .cert/ so browsers only ask you to trust it once. */
async function certificate(addresses) {
  const dir = join(here, '.cert');
  const saved = join(dir, 'cert.json');
  const names = ['localhost', '127.0.0.1', ...addresses];
  try {
    const old = JSON.parse(await readFile(saved, 'utf8'));
    if (names.every((n) => old.names.includes(n)) && old.expires > Date.now() + 7 * 86400000) return old;
  } catch {
    /* none yet */
  }
  const { generate } = await import('selfsigned');
  const expires = new Date(Date.now() + 365 * 86400000);
  const pems = await generate([{ name: 'commonName', value: 'Eye Rhythm Studio (this computer)' }], {
    algorithm: 'sha256',
    keySize: 2048,
    notBeforeDate: new Date(Date.now() - 86400000),
    notAfterDate: expires,
    extensions: [
      { name: 'basicConstraints', cA: false, critical: true },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...['127.0.0.1', ...addresses].map((ip) => ({ type: 7, ip }))] },
    ],
  });
  const made = { key: pems.private, cert: pems.cert, names, expires: expires.getTime() };
  await mkdir(dir, { recursive: true });
  await writeFile(saved, JSON.stringify(made), { mode: 0o600 });
  return made;
}

/** A temporary public address through Cloudflare. No account or router setup. */
async function openPublicLink(port) {
  const { bin, install, Tunnel } = await import('cloudflared');
  if (!existsSync(bin)) {
    console.log('  Downloading the sharing tool (first time only)…');
    await install(bin, {});
  }
  console.log('  Creating the public link…');
  const tunnel = Tunnel.quick(`http://localhost:${port}`);
  const timer = setTimeout(() => console.log('  Still waiting for Cloudflare. Check your internet connection, then run this again.'), 30000);
  tunnel.once('url', (url) => {
    clearTimeout(timer);
    console.log(`\n  ANYONE ON THE INTERNET   ${url}\n  (ready in a few seconds; works while this window stays open)\n`);
  });
  tunnel.on('error', (error) => console.log(`  Sharing problem: ${error.message}`));
  tunnel.on('exit', () => console.log('  The public link has closed. Your local addresses still work.'));
  process.on('SIGINT', () => {
    tunnel.stop();
    process.exit(0);
  });
}

async function main() {
  if (!existsSync(join(root, 'index.html'))) {
    console.error('The app has not been built yet. Run:  npm start');
    process.exit(1);
  }
  const addresses = lanAddresses();
  try {
    const secure = createHttpsServer(await certificate(addresses), handle);
    httpsPort = await listen(secure, Number(process.env.HTTPS_PORT) || 5443);
  } catch (error) {
    console.log(`Secure (https) address not available: ${error.message}`);
  }
  const port = await listen(createHttpServer(handle), Number(process.env.PORT) || 5173);

  console.log('\n  Eye Rhythm Studio is running. Keep this window open. Ctrl+C stops it.\n');
  console.log(`  This computer            http://localhost:${port}`);
  for (const ip of addresses) console.log(`  Same Wi-Fi               http://${ip}:${port}`);
  if (httpsPort) for (const ip of addresses) console.log(`  Same Wi-Fi, secure       https://${ip}:${httpsPort}   (use this to export video from a phone)`);
  if (!addresses.length) console.log('  No network found, so only this computer can open it.');
  console.log('');
  if (share) await openPublicLink(port).catch((error) => console.log(`  Could not create a public link: ${error.message}`));
}

main().catch((error) => {
  console.error(`Could not start: ${error.message}`);
  process.exit(1);
});
