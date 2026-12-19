# Deploying ShipCheck

One Linux server runs everything with Docker Compose (`docker-compose.yml`):

| Container | What it does |
| --- | --- |
| `mongo` | MongoDB 8, single-node replica set. Data in the `mongo-data` volume. Not reachable from outside. |
| `app` | The API and the website (`scripts/start-prod.mjs`), with Chromium for scans. Screenshots in the `app-data` volume. |
| `tunnel` | Cloudflare Tunnel: serves `https://shipcheck.skinetic.tech` without opening any ports. |
| `backup` | Dumps the database once a day into `deploy/backups/`, keeping the last 7. |

The steps below use **AWS EC2 on the AWS free plan**. Any Ubuntu server with Docker works the same way from step 2.

## Which server size

On the AWS free plan, EC2 only offers its free-tier-eligible sizes. Two of them suit ShipCheck:

| Size | Memory | Approx. cost in Mumbai | Use it for |
| --- | --- | --- | --- |
| **t3.small** | 2 GB | ~$0.75/day with disk | Day to day. One scan at a time. |
| **c7i-flex.large** | 4 GB | ~$2.25/day with disk | Evaluation days. Two scans at a time, faster. |

Start on **t3.small**. A few days before the evaluation, switch to c7i-flex.large (see "Change the server size" below), and switch back afterwards.
Costs come out of the free-plan credit. The free plan ends on its end date even if credit is left, and the server stops with it.

## 1. Create the server (AWS console)

1. Top right, set the region to **Asia Pacific (Mumbai) ap-south-1**.
2. **Billing and Cost Management → Budgets → Create budget**: a monthly cost budget of **$20** with an email alert at 80%. On the free plan, this can also earn extra credit.
3. **EC2 → Launch instance**:
   - Name: `shipcheck`
   - Image: **Ubuntu Server 24.04 LTS** (64-bit x86)
   - Instance type: **t3.small**
   - Key pair: **Create new key pair**, name `shipcheck`, type ED25519, format `.pem`. Save the downloaded file as `C:\Users\<you>\.ssh\shipcheck.pem`.
   - Network settings: allow **SSH traffic from My IP** only. Leave HTTP and HTTPS unticked: the site comes in through the Cloudflare tunnel.
   - Storage: **30 GiB gp3**
   - Launch.
4. Open the instance and copy its **Public IPv4 address**. It changes if the instance is stopped and started; the site's address doesn't, because the tunnel connects outward.

Lock the key file so SSH accepts it (PowerShell):

```powershell
icacls $HOME\.ssh\shipcheck.pem /inheritance:r /grant:r "$($env:USERNAME):R"
```

## 2. Prepare the server (once)

```powershell
ssh -i $HOME\.ssh\shipcheck.pem ubuntu@<SERVER-IP>
```

Then on the server:

```bash
# 2 GB swap, so a big scan can't run the server out of memory
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu      # log out and back in for this to apply

# The code
sudo git clone https://github.com/arbabhussainq/ShipCheck.git /opt/shipcheck
sudo chown -R ubuntu:ubuntu /opt/shipcheck
exit
```

## 3. Copy the secrets (never committed)

From PowerShell on your laptop, in `D:\ShipCheck`:

```powershell
scp -i $HOME\.ssh\shipcheck.pem .env ubuntu@<SERVER-IP>:/opt/shipcheck/.env
scp -i $HOME\.ssh\shipcheck.pem $HOME\.cloudflared\9ccf62f2-709b-46d2-9154-69a3eaadf341.json ubuntu@<SERVER-IP>:/opt/shipcheck/deploy/cloudflared/
```

On the server, create the tunnel config from the template and set the scan limit for a 2 GB server:

```bash
cd /opt/shipcheck
sed 's/<TUNNEL-ID>/9ccf62f2-709b-46d2-9154-69a3eaadf341/g' deploy/cloudflared/config.example.yml > deploy/cloudflared/config.yml
sed -i 's/^SCAN_GLOBAL_CONCURRENCY=.*/SCAN_GLOBAL_CONCURRENCY=1/' .env
```

The laptop's `.env` works as it is: `docker-compose.yml` overrides the settings that differ on the server
(`NODE_ENV`, `MONGODB_URI`, `DATA_DIR`, `APP_URL`, `CORS_ORIGINS`, the browser path).

## 4. Start it

**Stop `npm run share` on the laptop first.** It uses the same tunnel, and Cloudflare would split visitors between the two.

```bash
cd /opt/shipcheck
docker compose up -d --build      # the first build takes 5–15 minutes
docker compose ps                 # all four running; app and mongo "healthy"
docker compose logs -f app        # Ctrl+C to stop watching
```

Open https://shipcheck.skinetic.tech, sign up and run a scan.

## Change the server size

1. EC2 → Instances → `shipcheck` → **Instance state → Stop**, and wait for "Stopped".
2. **Actions → Instance settings → Change instance type** → `c7i-flex.large` (or back to `t3.small`).
3. **Instance state → Start**. ShipCheck starts by itself; the site is back in about a minute.
4. On c7i-flex.large you can allow two scans at once: on the server, set `SCAN_GLOBAL_CONCURRENCY=2` and `MONGO_CACHE_GB=0.5` in `.env`, then `docker compose up -d`.

## Everyday tasks

| Task | Command (in `/opt/shipcheck`) |
| --- | --- |
| Deploy new code | `git pull && docker compose up -d --build` |
| See errors | `docker compose logs --tail 200 app` |
| Restart | `docker compose restart app` |
| Stop everything | `docker compose down` (data is kept in the volumes) |
| List backups | `ls -lh deploy/backups` |
| Copy backups to the laptop | `scp -i $HOME\.ssh\shipcheck.pem -r ubuntu@<SERVER-IP>:/opt/shipcheck/deploy/backups .` (PowerShell) |

### Restore a backup

```bash
cd /opt/shipcheck
docker compose exec -T mongo mongorestore --uri='mongodb://mongo:27017/?replicaSet=rs0' \
  --archive --gzip --drop < deploy/backups/<FILE>.archive.gz
```

`--drop` replaces the current data with the backup's.

## Notes

- **Back up off the server too.** Backups in `deploy/backups` are lost if the instance is terminated. Copy them to the laptop now and then, and always before the free plan ends.
- **Moving to another provider** (for example when the free plan ends): copy the latest backup off, set up the new server from step 2, restore the backup. The site's address stays the same.
- **The Playwright image tag** in `Dockerfile` must match the `playwright` version in `apps/api/package.json`.
