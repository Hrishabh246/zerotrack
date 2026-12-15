# ZeroTrack

**Self-hosted zero-based personal budget manager.**
Created by **Hrishabh Divya Jha**.

ZeroTrack is a private, local-first web app for zero-based budgeting.
No cloud, no API keys, no subscriptions — all your data stays on **your** machine.

![Dashboard](screenshots/dashboard.png)

## 🚀 Install in ONE command (no cloning, no building)

The ready-to-run image is published automatically on every update.
Copy-paste one of these:

**Podman** (Fedora/Nobara default):
```bash
podman run -d --name zerotrack -p 9100:8080 -v zt-data:/data -v zt-backups:/backups --restart unless-stopped ghcr.io/hrishabh246/zerotrack
```

**Docker:**
```bash
docker run -d --name zerotrack -p 9100:8080 -v zt-data:/data -v zt-backups:/backups --restart unless-stopped ghcr.io/hrishabh246/zerotrack
```

Then open **http://localhost:9100** (from other devices: `http://<machine-IP>:9100`).

## 🚀 Or get the source in 3 steps

1. **Download** — click the green **Code** button → **Download ZIP**
   (or: `git clone https://github.com/Hrishabh246/zerotrack.git`)
2. **Run** — in the folder, one command:
   ```bash
   docker compose up -d        # or:  podman compose up -d
   ```
3. **Open** — **http://localhost:9100** in your browser
   (from your phone / other devices: `http://<machine-IP>:9100`)

> 💡 **Don't want to build?** Download a prebuilt image instead:
> **Actions** tab → latest ✅ run → **Artifacts** → `zerotrack-image` →
> then `docker load -i zerotrack-image.tar` (or `podman load`) and run it.

## Screenshots

| Dashboard | Budget planning |
|---|---|
| ![Dashboard](screenshots/dashboard.png) | ![Planning](screenshots/planning.png) |

![Settings & backups](screenshots/settings-backup.png)

## Features

- **Zero-based budgeting** — give every rupee/dollar a job
- **Transactions** with categories, budgets and monthly envelopes
- **Investments** — FD, bonds, mutual funds with buy/sell/receive tracking
- **Goals** and **Debt** payoff tracking with charts
- **Dashboard** with animated income/expense/savings breakdown
- **Auto-backups** — a ZIP backup is created every 6 hours, stored safely
- **Mobile-friendly** — custom touch date pickers, works great on phones
- **Single login** stored only on your machine; wrong passwords get rate-limited

## Run it with Docker or Podman

You only need Docker **or** Podman (Fedora/Nobara ship Podman by default).

```bash
# 1. get the source
git clone https://github.com/Hrishabh246/zerotrack.git
cd zerotrack

# 2. one command — builds and starts (first time takes ~2-4 minutes)
docker compose up -d        # or:  podman compose up -d
```

Your data lives in the `zerotrack-data` volume and backups in
`zerotrack-backups` — both survive restarts and updates.

### Plain Docker / Podman (no compose)

```bash
docker build -t zerotrack .        # or: podman build -t zerotrack .
docker run -d --name zerotrack -p 9100:8080 \
    -v zt-data:/data -v zt-backups:/backups \
    --restart unless-stopped zerotrack
```

📘 Full day-to-day guide (ports, firewall, stop/start, password reset,
complete removal): see **[HOW-TO-RUN.txt](HOW-TO-RUN.txt)**.

## 🔄 Update to the latest version

```bash
podman pull ghcr.io/hrishabh246/zerotrack     # or: docker pull ...
podman stop zerotrack && podman rm zerotrack  # remove old container
# then run the install command again from the top of this page
```

Your data is safe — it lives in the `zt-data` / `zt-backups` volumes,
not in the container. Updating never touches it.

## 💥 Remove everything (complete uninstall)

Stopping is NOT deleting. To remove ZeroTrack **and all its data + backups**:

```bash
# 1. remove the container
podman stop zerotrack && podman rm zerotrack      # or: docker ...

# 2. remove the storage (your database + backup ZIPs live here)
podman volume rm zt-data zt-backups               # or: docker volume rm ...

# 3. (optional) free disk space — remove the downloaded image
podman rmi ghcr.io/hrishabh246/zerotrack          # or: docker rmi ...
```

⚠️ After step 2 your financial data is **gone forever** (no recovery).
Download a backup ZIP first (Settings → Backups) if you might need it.

Verify it's all gone:
```bash
podman ps -a | grep zerotrack ; podman volume ls | grep zt-   # both should show nothing
```

## 🔁 Day-to-day commands

```bash
podman stop zerotrack      # stop
podman start zerotrack     # start (same port + data return)
podman logs -f zerotrack   # watch logs
```

## Run without Docker (Node.js)

Requires Node.js 20+.

```bash
npm install
npm run build -w web       # builds the frontend
npm start -w server        # serves on http://localhost:8080
```

## Tech stack

- **Backend:** Node.js + Express, SQLite (better-sqlite3)
- **Frontend:** React + Vite + TypeScript + Tailwind + ECharts
- **No external services** — fully offline-capable after first install

## Privacy

ZeroTrack is local-only. Nothing is ever sent anywhere. Your account,
transactions and backups exist solely on the machine you host it on.

---

© Hrishabh Divya Jha — ZeroTrack