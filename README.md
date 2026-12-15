# ZeroTrack

**Self-hosted zero-based personal budget manager.**
Created by **Hrishabh Divya Jha**.

ZeroTrack is a private, local-first web app for zero-based budgeting.
No cloud, no API keys, no subscriptions — all your data stays on **your** machine.

![Dashboard](screenshots/dashboard.png)

## 🚀 Install in ONE command (no cloning, no building)

The ready-to-run image is published automatically on every update.
Copy-paste the command for your tool:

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

   **Podman:**
   ```bash
   podman compose up -d
   ```

   **Docker:**
   ```bash
   docker compose up -d
   ```

3. **Open** — **http://localhost:9100** in your browser
   (from your phone / other devices: `http://<machine-IP>:9100`)

> 💡 **Don't want to build?** Download a prebuilt image instead:
> **Actions** tab → latest ✅ run → **Artifacts** → `zerotrack-image` → then load it:

**Podman:**
```bash
podman load -i zerotrack-image.tar
```

**Docker:**
```bash
docker load -i zerotrack-image.tar
```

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

**1. Get the source:**
```bash
git clone https://github.com/Hrishabh246/zerotrack.git
cd zerotrack
```

**2. Build and start** (first time takes ~2-4 minutes):

**Podman:**
```bash
podman compose up -d
```

**Docker:**
```bash
docker compose up -d
```

Your data lives in the `zerotrack-data` volume and backups in
`zerotrack-backups` — both survive restarts and updates.

### Plain Docker / Podman (no compose)

**Build the image:**

**Podman:**
```bash
podman build -t zerotrack .
```

**Docker:**
```bash
docker build -t zerotrack .
```

**Run it:**

**Podman:**
```bash
podman run -d --name zerotrack -p 9100:8080 -v zt-data:/data -v zt-backups:/backups --restart unless-stopped zerotrack
```

**Docker:**
```bash
docker run -d --name zerotrack -p 9100:8080 -v zt-data:/data -v zt-backups:/backups --restart unless-stopped zerotrack
```

📝 **Note:** the examples use port **9100**. If 9100 is busy on your machine,
change the LEFT number in `-p 9100:8080` to any free port — the RIGHT side
(8080) always stays the same. See "Change the port" below.

## 🔌 Change the port (if 9100 is busy)

The rule: `-p <YOUR-PORT>:8080` — left = what you type in the browser,
right = always 8080 (the app's internal port). Example: `-p 8081:8080`
→ open `http://localhost:8081`.

**Linux / macOS (Podman):**
```bash
podman stop zerotrack && podman rm zerotrack
podman run -d --name zerotrack -p 8081:8080 -v zt-data:/data -v zt-backups:/backups --restart unless-stopped ghcr.io/hrishabh246/zerotrack
```

**Linux / macOS (Docker):**
```bash
docker stop zerotrack && docker rm zerotrack
docker run -d --name zerotrack -p 8081:8080 -v zt-data:/data -v zt-backups:/backups --restart unless-stopped ghcr.io/hrishabh246/zerotrack
```

**Windows (PowerShell — Podman or Docker, same command):**
```powershell
podman stop zerotrack; podman rm zerotrack
podman run -d --name zerotrack -p 8081:8080 -v zt-data:/data -v zt-backups:/backups --restart unless-stopped ghcr.io/hrishabh246/zerotrack
```
```powershell
docker stop zerotrack; docker rm zerotrack
docker run -d --name zerotrack -p 8081:8080 -v zt-data:/data -v zt-backups:/backups --restart unless-stopped ghcr.io/hrishabh246/zerotrack
```

**If using the source folder instead (docker-compose.yml):**
open `docker-compose.yml` in any text editor and change the line
`- "9100:8080"` to your free port, e.g. `- "8081:8080"` — then run
`podman compose up -d` (or `docker compose up -d`) again.

📘 Full day-to-day guide (ports, firewall, stop/start, password reset,
complete removal): see **[HOW-TO-RUN.txt](HOW-TO-RUN.txt)**.

## 🔄 Update to the latest version

**1. Download the new image:**

**Podman:**
```bash
podman pull ghcr.io/hrishabh246/zerotrack
```

**Docker:**
```bash
docker pull ghcr.io/hrishabh246/zerotrack
```

**2. Remove the old container:**

**Podman:**
```bash
podman stop zerotrack && podman rm zerotrack
```

**Docker:**
```bash
docker stop zerotrack && docker rm zerotrack
```

**3. Run the install command again** from the top of this page.

Your data is safe — it lives in the `zt-data` / `zt-backups` volumes,
not in the container. Updating never touches it.

## 💥 Remove everything (complete uninstall)

Stopping is NOT deleting. To remove ZeroTrack **and all its data + backups**:

⚠️ Warning: after removing the storage, your financial data is **gone forever** (no recovery).
Download a backup ZIP first (Settings → Backups) if you might need it.

**If you use Podman** (all three commands together):
```bash
podman stop zerotrack && podman rm zerotrack
podman volume rm zt-data zt-backups
podman rmi ghcr.io/hrishabh246/zerotrack
```

**If you use Docker** (all three commands together):
```bash
docker stop zerotrack && docker rm zerotrack
docker volume rm zt-data zt-backups
docker rmi ghcr.io/hrishabh246/zerotrack
```

What each line does:
1. Remove the container
2. Remove the storage (your database + backup ZIPs live here)
3. (Optional) Free disk space — remove the downloaded image

**Verify it's all gone** (should show nothing):

**Podman:**
```bash
podman ps -a | grep zerotrack ; podman volume ls | grep zt-
```

**Docker:**
```bash
docker ps -a | grep zerotrack ; docker volume ls | grep zt-
```

## 🔁 Day-to-day commands

**Stop:**

**Podman:**
```bash
podman stop zerotrack
```

**Docker:**
```bash
docker stop zerotrack
```

**Start** (same port + data return):

**Podman:**
```bash
podman start zerotrack
```

**Docker:**
```bash
docker start zerotrack
```

**Watch logs:**

**Podman:**
```bash
podman logs -f zerotrack
```

**Docker:**
```bash
docker logs -f zerotrack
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