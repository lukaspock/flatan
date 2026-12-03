# Deployment guide

**Auf Deutsch, kurz:** Das Spiel ist ein einzelner Node-Server (Port 3000), der auch den Client
ausliefert. Für ein Spiel im selben WLAN reicht `npm run build && npm start` und die
`http://<LAN-IP>:3000`-Adresse, die der Server beim Start ausgibt. Für ein Spiel mit Freunden
über das Internet ist `cloudflared` (Abschnitt 4) am schnellsten: kein Port-Forwarding, kostenloses
HTTPS. Dauerhaft betreibst du es auf einem VPS mit Docker und Caddy (Abschnitt 2) oder bei
Fly.io/Render/Railway (Abschnitt 3). Wichtig: **immer nur eine Server-Instanz** (die Räume liegen
im Arbeitsspeicher, gespeichert wird in SQLite) und das Verzeichnis `DATA_DIR` auf einem
**persistenten Volume**, sonst sind Spiele nach einem Neustart weg. `PUBLIC_ORIGIN` auf die
öffentliche Adresse setzen (z. B. `https://spiel.example.com`).

What was actually tested: the Docker image (build, run, health check, non-root user, restart with
the data volume restoring a room) and the plain `npm start` path. The Caddy, nginx, cloudflared,
Fly.io, Render and Railway sections follow each tool's documented behaviour but were **not run
against real accounts**; treat them as a checklist and report what differs.

## Contents

1. LAN play (same Wi-Fi, no Docker)
2. A VPS with Docker and Caddy (recommended permanent setup)
3. Fly.io, Render, Railway
4. A quick game with friends through a cloudflared tunnel
5. Environment variables, backups, operations, troubleshooting

## Facts that apply everywhere

- One process serves the web client, the Socket.IO WebSocket (`/socket.io`) and `GET /healthz`.
- **Run exactly one instance.** Rooms and sockets live in that process's memory. Two instances
  behind a load balancer would split players into different worlds. (Scaling out later would need
  the Socket.IO Redis adapter, sticky sessions and room-to-instance routing; it is not built.)
- Game state is saved to SQLite at `DATA_DIR/catan.db` after every command. After a restart the
  server restores unfinished rooms; players reconnect automatically with the token the browser
  stored. Without a persistent `DATA_DIR`, a redeploy loses all running games.
- Anything in front of the server (proxy, tunnel, platform router) must pass **WebSocket
  upgrades** and must not close idle connections within a few minutes.
- Players need HTTPS when the page is not on `localhost` or a LAN IP (the "copy invite link"
  button uses the clipboard API, which browsers only allow on secure origins).

---

## 1. LAN play

Needs Node.js 20 or newer. Windows (PowerShell), macOS and Linux use the same commands.

```
git clone <your repo url> catan-seas
cd catan-seas
npm install
npm run build
npm start
```

The server prints something like:

```
  This computer:  http://localhost:3000
  On your network: http://192.168.1.23:3000
```

Everyone on the same Wi-Fi opens the "On your network" address. The host creates a room and shares
the 6-character code or the invite link (`http://192.168.1.23:3000/?room=ABC234`).

If friends cannot connect:

- **Windows** asks "Allow Node.js through the firewall?" on first start: allow it on Private
  networks. Later: Windows Security > Firewall > Allow an app > Node.js JavaScript Runtime.
- **macOS**: System Settings > Network > Firewall > allow incoming connections for `node`.
- **Linux (ufw)**: `sudo ufw allow 3000/tcp`.
- Guest Wi-Fi networks often isolate devices from each other ("client isolation"); use the normal
  network or a phone hotspot.
- Another program uses port 3000: `npx cross-env PORT=4000 npm start`.

---

## 2. A VPS with Docker and Caddy

Any small VPS works (1 vCPU / 1 GB RAM is plenty for 8 players). Example: Ubuntu 24.04, a domain
`game.example.com` whose A record points to the server's IP.

### 2.1 Install Docker and open the firewall

```
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER        # log out and in again afterwards
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
```

Do **not** open port 3000 to the internet; only Caddy talks to it.

### 2.2 Get the code and configure

```
git clone <your repo url> catan-seas
cd catan-seas
cat > .env <<'ENV'
PUBLIC_ORIGIN=https://game.example.com
ADMIN_TOKEN=change-me-to-a-long-random-string
BIND_ADDRESS=127.0.0.1
ENV
```

(`.env` is git-ignored. Generate a token with `openssl rand -hex 24`.)

### 2.3 Run the game container

`BIND_ADDRESS=127.0.0.1` (set above) publishes the game port on localhost only, so just the
reverse proxy can reach it:

```
docker compose up -d --build
docker compose ps          # STATUS should say (healthy) after ~15 s
curl http://127.0.0.1:3000/healthz
```

### 2.4 Caddy (automatic HTTPS)

Option A, Caddy from the package repository (see caddyserver.com/docs/install):

```
sudo cp Caddyfile.example /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile      # replace game.example.com
sudo systemctl reload caddy
```

Option B, Caddy as a second container: add this to `docker-compose.yml` under `services:`, change
`reverse_proxy` in the Caddyfile to `catan:3000`, and remove the `ports:` entry of the `catan`
service:

```yaml
caddy:
  image: caddy:2
  restart: unless-stopped
  ports: ['80:80', '443:443']
  volumes:
    - ./Caddyfile.example:/etc/caddy/Caddyfile:ro
    - caddy-data:/data
```

and add `caddy-data:` under `volumes:`.

Open `https://game.example.com`. Caddy gets the certificate on the first request (needs ports 80
and 443 reachable and the DNS record in place).

### 2.5 nginx instead of Caddy

Use `deploy/nginx.conf.example` (contains the required `Upgrade`/`Connection` headers), then
`sudo certbot --nginx -d game.example.com` and `sudo nginx -t && sudo systemctl reload nginx`.

### 2.6 Updating

```
cd catan-seas && git pull && docker compose up -d --build
```

The container stops with SIGTERM, tells players "The server is restarting. Your game is saved.",
and comes back with all rooms restored (players reconnect by themselves).

---

## 3. Fly.io, Render, Railway

All three build the repo's `Dockerfile`. Common rules: **one instance, a persistent volume
mounted at `/data`, `PUBLIC_ORIGIN` set to the public https URL, no auto-sleep** (a sleeping
service drops live games).

### 3.1 Fly.io

```
curl -L https://fly.io/install.sh | sh        # or: winget install flyctl  (Windows)
fly auth login
cp deploy/fly.toml.example fly.toml            # edit "app" and region
fly launch --no-deploy --copy-config           # no Postgres/Redis when asked
fly volumes create catan_data --size 1 --region fra
fly secrets set PUBLIC_ORIGIN=https://<app>.fly.dev ADMIN_TOKEN=$(openssl rand -hex 24)
fly deploy
fly scale count 1
fly status
```

A volume belongs to one machine in one region, which fits the single-instance rule. Fly terminates
TLS and supports WebSockets without extra settings. Check `fly logs` for "Restored N room(s)" after
a redeploy.

### 3.2 Render

1. New > Blueprint, connect the repo, use `deploy/render.yaml.example` (copy it to `render.yaml`)
   or create a "Web Service" with Runtime = Docker by hand.
2. Instance type must support a **Disk** (paid): add a disk mounted at `/data`, 1 GB.
3. Environment: `DATA_DIR=/data`, `PUBLIC_ORIGIN=https://<service>.onrender.com`, optional `ADMIN_TOKEN`.
4. Health check path `/healthz`. Keep instances at 1. Free instances sleep and have no disk, so
   they are only good for a short test (games are lost on sleep/redeploy).

### 3.3 Railway

1. New Project > Deploy from GitHub repo. Railway detects the `Dockerfile`.
2. Service > Settings: replicas = 1. Add a **Volume** with mount path `/data`.
3. Variables: `DATA_DIR=/data`, `PUBLIC_ORIGIN=https://<service>.up.railway.app` (after you
   generated a domain under Settings > Networking), optional `ADMIN_TOKEN`. Railway sets `PORT`
   itself and the server reads it, so do not hard-code it.
4. Health check path `/healthz` (Settings > Deploy).

---

## 4. A quick game with friends: cloudflared tunnel

No domain, no router settings, free HTTPS. The game runs on your computer; friends reach it
through a temporary `https://something.trycloudflare.com` address. It only works while your
computer and the two commands below keep running.

1. Install cloudflared: macOS `brew install cloudflared`, Windows `winget install Cloudflare.cloudflared`,
   Linux: package from developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads.
2. Terminal 1, start the game: `npm run build && npm start` (check `http://localhost:3000` works).
3. Terminal 2: `cloudflared tunnel --url http://localhost:3000`
4. It prints `https://<random-words>.trycloudflare.com`. Open it yourself, create a room and send
   the invite link (it carries that address) to your friends.
5. Optional but tidy: restart the game with the tunnel address so CORS matches exactly:
   `npx cross-env PUBLIC_ORIGIN=https://<random-words>.trycloudflare.com npm start`. The game itself
   works without it because the page and the sockets share one origin.

Stop the tunnel with Ctrl+C; the address is gone. A new run gets a new address, but running games
are kept in `./data` and rejoin works once you share the new link.
(Permanent named tunnels need a free Cloudflare account and a domain: `cloudflared tunnel login`,
`cloudflared tunnel create catan`, then `cloudflared tunnel route dns catan game.example.com`.)

---

## 5. Reference

### Environment variables

| Variable         | Default | Meaning                                                                                             |
| ---------------- | ------- | --------------------------------------------------------------------------------------------------- |
| `PORT`           | 3000    | Listen port (platforms like Railway/Render inject it)                                               |
| `HOST`           | 0.0.0.0 | Listen address. Use `127.0.0.1` when only a local proxy should reach it                             |
| `PUBLIC_ORIGIN`  | unset   | Public URL, e.g. `https://game.example.com`. CORS allows only this origin                           |
| `DATA_DIR`       | ./data  | Folder for `catan.db` (SQLite). `/data` in the Docker image: mount a volume                         |
| `MAX_ROOMS`      | 100     | Upper limit of simultaneous rooms                                                                   |
| `ROOM_TTL_HOURS` | 24      | Idle rooms are removed after this long                                                              |
| `LOG_LEVEL`      | info    | `fatal` ... `trace` or `silent`                                                                     |
| `ADMIN_TOKEN`    | unset   | Enables `GET /admin/rooms` and `DELETE /admin/rooms/:code` (header `Authorization: Bearer <token>`) |

### Admin and health

```
curl https://game.example.com/healthz
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://game.example.com/admin/rooms
curl -X DELETE -H "Authorization: Bearer $ADMIN_TOKEN" https://game.example.com/admin/rooms/ABC234
```

### Backup and restore

The whole state is `catan.db` (plus `-wal`/`-shm` files while running). Safe copy of the Docker volume:

```
docker compose stop
docker run --rm -v catan-seas_catan-data:/data -v "$PWD":/backup busybox tar czf /backup/catan-data.tgz -C /data .
docker compose start
```

(The volume name is `<project folder>_catan-data`; see `docker volume ls`.)

### Load check after deploying

```
npm run bots -- --url https://game.example.com --players 8 --turns 100
```

Bots join as normal clients, play a 100-turn game and print errors, command latency and the size
of every view (budget: under 50 KB each).

### Troubleshooting

| Symptom                                          | Cause / fix                                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Page loads, game says "server unreachable"       | Proxy blocks WebSocket upgrades: check the `Upgrade` headers (nginx) or any CDN WebSocket toggle  |
| Connection drops every ~60 s                     | Proxy idle timeout: raise `proxy_read_timeout` / platform idle timeout                            |
| Games gone after redeploy                        | `/data` is not a persistent volume                                                                |
| Players split into separate worlds               | More than one instance is running: scale to 1                                                     |
| Browser console shows a CORS error               | `PUBLIC_ORIGIN` does not match the address in the browser (scheme, host, port, no trailing slash) |
| `better-sqlite3` fails to load on a host install | Node version changed after `npm install`: run `npm rebuild better-sqlite3`                        |
| Container "unhealthy"                            | `docker compose logs catan`; usual cause is an unwritable `/data` volume (owner must be uid 1000) |
