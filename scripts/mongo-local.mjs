// Starts a project-local single-node MongoDB replica set (rs0) on 127.0.0.1:27019,
// separate from any system MongoDB service. Data lives in ./.data/mongo (git-ignored).
// Transactions need a replica set (PRD 29.5).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = join(root, '.data', 'mongo');
const port = Number(process.env.MONGO_LOCAL_PORT ?? 27019);
mkdirSync(dbPath, { recursive: true });

const mongod = spawn(
  'mongod',
  ['--replSet', 'rs0', '--port', String(port), '--bind_ip', '127.0.0.1', '--dbpath', dbPath, '--quiet'],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
mongod.on('error', (err) => {
  console.error(`could not start mongod (is MongoDB installed and on PATH?): ${err.message}`);
  process.exit(1);
});
mongod.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => mongod.kill(sig));

async function initiate() {
  const uri = `mongodb://127.0.0.1:${port}/?directConnection=true`;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 1000 }).asPromise();
      const admin = conn.db.admin();
      try {
        await admin.command({ replSetGetStatus: 1 });
      } catch (err) {
        if (err?.codeName !== 'NotYetInitialized') throw err;
        await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
      }
      await conn.close();
      console.log(`mongo: replica set rs0 ready on 127.0.0.1:${port}`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  console.error('mongo: replica set did not become ready');
}
void initiate();
