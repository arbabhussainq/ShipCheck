/**
 * `npm run share`: puts ShipCheck on a public HTTPS address through Cloudflare.
 * If ~/.cloudflared/shipcheck.yml exists (a named tunnel; see README), it serves the fixed hostname in that file, such
 * as https://shipcheck.skinetic.tech. Otherwise it uses a quick tunnel: a random trycloudflare.com address, no account.
 * Builds the site, then starts MongoDB, the web server, the tunnel and the API (in production mode, with APP_URL and
 * CORS_ORIGINS set to the tunnel address, so email links point at it). Ctrl+C stops everything.
 * Flags: --no-build skips the build when nothing changed since the last run; --quick uses a quick tunnel even when
 * the named one is set up.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { connect } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const WEB_PORT = 5190;
const API_PORT = 4100;
const DB_PORT = 27019;
const win = process.platform === "win32";
const CLOUDFLARED =
  process.env.CLOUDFLARED ??
  [
    "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe",
    "C:\\Program Files\\cloudflared\\cloudflared.exe",
  ].find(existsSync) ??
  "cloudflared";

const children = [];
let stopping = false;

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  console.log("\nStopping ShipCheck…");
  for (const c of children.reverse()) {
    if (c.exitCode !== null) continue;
    if (win)
      spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    else c.kill("SIGTERM");
  }
  process.exit(code);
}
process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));

function start(
  name,
  cmd,
  args,
  { cwd = root, env = process.env, onLine } = {},
) {
  const c = spawn(cmd, args, {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  children.push(c);
  for (const stream of [c.stdout, c.stderr]) {
    let buf = "";
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trimEnd();
        buf = buf.slice(i + 1);
        if (!line) continue;
        if (onLine?.(line) === false) continue;
        console.log(`[${name}] ${line}`);
      }
    });
  }
  c.on("error", (err) => {
    console.error(`[${name}] could not start: ${err.message}`);
    stopAll(1);
  });
  c.on("exit", (code) => {
    if (stopping) return;
    console.error(
      `[${name}] stopped unexpectedly (exit code ${code}). Stopping everything; run npm run share again.`,
    );
    stopAll(1);
  });
  return c;
}

const inUse = (port) =>
  new Promise((resolve) => {
    const s = connect(port, "127.0.0.1");
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
  });

async function waitFor(url, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

// 1. Nothing else may hold the ports (npm run dev uses the same ones).
for (const port of [WEB_PORT, API_PORT, DB_PORT]) {
  if (await inUse(port)) {
    console.error(
      `Port ${port} is already in use. Stop npm run dev (or the other program on it), then run npm run share again.`,
    );
    process.exit(1);
  }
}

// 2. Build the shared package and the site.
if (!process.argv.includes("--no-build")) {
  for (const ws of ["@shipcheck/shared", "@shipcheck/web"]) {
    console.log(`Building ${ws}…`);
    const r = spawnSync("npm", ["run", "build", "-w", ws], {
      cwd: root,
      stdio: "inherit",
      shell: win,
    });
    if (r.status !== 0) {
      console.error(
        `The ${ws} build failed; fix the error above and run npm run share again.`,
      );
      process.exit(1);
    }
  }
}

// 3. Database and web server.
start("db", process.execPath, [join(root, "scripts", "mongo-local.mjs")]);
start("web", process.execPath, [join(root, "scripts", "serve-web.mjs")], {
  env: {
    ...process.env,
    WEB_PORT: String(WEB_PORT),
    API_PORT: String(API_PORT),
  },
});

// 4. The tunnel. A named tunnel when ShipCheck has one (its own config file, so Skinetic's config.yml is never read).
const namedConfig = join(homedir(), ".cloudflared", "shipcheck.yml");
const namedHost =
  existsSync(namedConfig) && !process.argv.includes("--quick")
    ? readFileSync(namedConfig, "utf8").match(
        /^\s*-?\s*hostname:\s*(\S+)/m,
      )?.[1]
    : undefined;
const dataDir = join(root, ".data");
mkdirSync(dataDir, { recursive: true });

// Quick tunnel otherwise. A config file of its own keeps cloudflared from reading ~/.cloudflared/config.yml (a named tunnel from
// another project), which quick tunnels refuse to run beside. http2 because QUIC is slow on some connections.
const emptyConfig = join(dataDir, "cloudflared-quick.yml");
writeFileSync(
  emptyConfig,
  "# Stand-in config for quick tunnels: see scripts/share.mjs\nno-autoupdate: true\n",
);
const publicUrl = namedHost
  ? await new Promise((resolve) => {
      const timer = setTimeout(() => {
        console.error(
          "The ShipCheck tunnel did not connect to Cloudflare within 60 seconds. Check the internet connection and run npm run share again.",
        );
        stopAll(1);
      }, 60_000);
      start("tunnel", CLOUDFLARED, ["tunnel", "--config", namedConfig, "run"], {
        onLine(line) {
          if (/Registered tunnel connection/.test(line)) {
            clearTimeout(timer);
            resolve(`https://${namedHost}`);
          }
          return /\b(ERR|WRN)\b/.test(line) && !/is outdated/.test(line);
        },
      });
    })
  : await new Promise((resolve) => {
      const timer = setTimeout(() => {
        console.error(
          "Cloudflare did not hand out an address within 60 seconds. Check the internet connection and run npm run share again.",
        );
        stopAll(1);
      }, 60_000);
      start(
        "tunnel",
        CLOUDFLARED,
        [
          "tunnel",
          "--config",
          emptyConfig,
          "--no-autoupdate",
          "--protocol",
          "http2",
          "--url",
          `http://localhost:${WEB_PORT}`,
        ],
        {
          onLine(line) {
            const m = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
            if (m) {
              clearTimeout(timer);
              resolve(m[0]);
            }
            // cloudflared is chatty; keep warnings and errors only.
            return /\b(ERR|WRN)\b/.test(line);
          },
        },
      );
    });

// 5. The API, in production mode, addressed by the tunnel URL (and localhost, for using it on this laptop).
const apiEnv = {
  ...process.env,
  NODE_ENV: "production",
  APP_URL: publicUrl,
  CORS_ORIGINS: `${publicUrl},http://localhost:${WEB_PORT}`,
  API_PORT: String(API_PORT),
};
start(
  "api",
  process.execPath,
  [
    join(root, "node_modules", "tsx", "dist", "cli.mjs"),
    "--env-file-if-exists=../../.env",
    "src/server.ts",
  ],
  {
    cwd: join(root, "apps", "api"),
    env: apiEnv,
    // The API logs JSON; show only warnings and errors (level 40 and above) so the link stays easy to find.
    onLine: (line) => !/^\{"level":(10|20|30),/.test(line),
  },
);

if (!(await waitFor(`http://127.0.0.1:${WEB_PORT}/api/health`, 90_000))) {
  console.error(
    "The API did not start within 90 seconds. Read the [api] lines above for the reason.",
  );
  stopAll(1);
}
const reachable = await waitFor(`${publicUrl}/api/health`, 60_000);
writeFileSync(join(dataDir, "share-url.txt"), publicUrl + "\n");

const bar = "─".repeat(publicUrl.length + 4);
console.log(`\n┌${bar}┐\n│  ${publicUrl}  │\n└${bar}┘`);
console.log(
  reachable
    ? "ShipCheck is live at the address above. Send it to the judges."
    : "ShipCheck is running, but the address did not answer yet. Give it a minute, then open it in a browser.",
);
console.log(
  `Keep this window open and the laptop awake. Ctrl+C stops it.${namedHost ? "" : " The address changes every time you restart."}\n`,
);
