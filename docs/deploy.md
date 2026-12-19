# Deploying ShipCheck

One Linux server runs everything with Docker Compose (`docker-compose.yml`):

| Container | What it does |
| --- | --- |
| `mongo` | MongoDB 8, single-node replica set. Data in the `mongo-data` volume. Not reachable from outside. |
| `app` | The API and the website (`scripts/start-prod.mjs`), with Chromium for scans. Screenshots in the `app-data` volume. |
| `tunnel` | Cloudflare Tunnel: serves `https://shipcheck.skinetic.tech` without opening any ports. |
| `backup` | Dumps the database once a day into `deploy/backups/`, keeping the last 7. |

## 1. Create the server

1. Redeem the DigitalOcean offer in the GitHub Student Developer Pack, then create a **Droplet**:
   - Image: **Ubuntu 24.04 LTS**
   - Size: **Basic, 4 GB RAM / 2 vCPU** (Chromium and MongoDB together need it)
   - Region: **Bangalore (BLR1)**, the closest to Pakistan
   - Authentication: **SSH key** (add the public key from `C:\Users\<you>\.ssh\id_ed25519.pub`; make one with `ssh-keygen -t ed25519` if you have none)
2. Note the Droplet's IP address.

## 2. Prepare the server (once)

From PowerShell on your laptop:

```powershell
ssh root@<SERVER-IP>
```

Then on the server:

```bash
# 2 GB swap, so a big scan can't run the server out of memory
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

# Docker
curl -fsSL https://get.docker.com | sh

# Firewall: SSH only (the site comes in through the Cloudflare tunnel)
ufw allow OpenSSH && ufw --force enable

# The code
git clone https://github.com/arbabhussainq/ShipCheck.git /opt/shipcheck
```

## 3. Copy the secrets (never committed)

From PowerShell on your laptop, in `D:\ShipCheck`:

```powershell
scp .env root@<SERVER-IP>:/opt/shipcheck/.env
scp $HOME\.cloudflared\9ccf62f2-709b-46d2-9154-69a3eaadf341.json root@<SERVER-IP>:/opt/shipcheck/deploy/cloudflared/
```

On the server, create the tunnel config from the template:

```bash
cd /opt/shipcheck/deploy/cloudflared
sed 's/<TUNNEL-ID>/9ccf62f2-709b-46d2-9154-69a3eaadf341/g' config.example.yml > config.yml
```

The laptop's `.env` works as it is: `docker-compose.yml` overrides the settings that differ on the server
(`NODE_ENV`, `MONGODB_URI`, `DATA_DIR`, `APP_URL`, `CORS_ORIGINS`, the browser path).

## 4. Start it

**Stop `npm run share` on the laptop first.** It uses the same tunnel, and Cloudflare would split visitors between the two.

```bash
cd /opt/shipcheck
docker compose up -d --build      # the first build takes 5–10 minutes
docker compose ps                 # all four should be "running"; app and mongo "healthy"
docker compose logs -f app        # Ctrl+C to stop watching
```

Open https://shipcheck.skinetic.tech, sign up and run a scan.

## Everyday tasks

| Task | Command (in `/opt/shipcheck`) |
| --- | --- |
| Deploy new code | `git pull && docker compose up -d --build` |
| See errors | `docker compose logs --tail 200 app` |
| Restart | `docker compose restart app` |
| Stop everything | `docker compose down` (data is kept in the volumes) |
| List backups | `ls -lh deploy/backups` |
| Copy backups to the laptop | `scp -r root@<SERVER-IP>:/opt/shipcheck/deploy/backups .` (PowerShell) |

### Restore a backup

```bash
cd /opt/shipcheck
docker compose exec -T mongo mongorestore --uri='mongodb://mongo:27017/?replicaSet=rs0' \
  --archive --gzip --drop < deploy/backups/<FILE>.archive.gz
```

`--drop` replaces the current data with the backup's.

## Notes

- **Back up off the server too.** Backups in `deploy/backups` are lost if the Droplet is deleted. Copy them to the laptop now and then, or turn on DigitalOcean's weekly Droplet backups (20% of the Droplet price).
- **Scan capacity.** `SCAN_GLOBAL_CONCURRENCY` in `.env` sets how many scans run at once (default 2). On 4 GB, 3 is safe.
- **The Playwright image tag** in `Dockerfile` must match the `playwright` version in `apps/api/package.json`.
