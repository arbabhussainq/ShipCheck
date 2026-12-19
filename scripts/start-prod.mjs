/**
 * Production entry point (the Docker image's command): runs the built API and the web server side by side.
 * The web server serves apps/web/dist and forwards /api to the API on the same origin. If either process stops,
 * this one stops too, so Docker's restart policy brings the whole app back. Node built-ins only.
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const children = [];
let stopping = false;

function run(name, args, cwd) {
  const child = spawn(process.execPath, args, { cwd, env: process.env, stdio: 'inherit' });
  children.push(child);
  child.on('exit', (code, signal) => {
    if (stopping) return;
    console.error(`${name} stopped (${signal ?? `exit code ${code}`}); stopping ShipCheck so it can restart cleanly.`);
    stop(code || 1);
  });
  return child;
}

function stop(code = 0) {
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  // Give the API time to finish its graceful shutdown (it closes the browser and the database).
  setTimeout(() => process.exit(code), 10_000).unref();
  Promise.all(children.map((c) => (c.exitCode !== null ? null : new Promise((r) => c.once('exit', r))))).then(() => process.exit(code));
}
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));

run('api', ['dist/server.js'], join(root, 'apps', 'api'));
run('web', [join(root, 'scripts', 'serve-web.mjs')], root);
