# ResearchHub

A research collaboration platform focusing on regional issues, bridging academia between Central Asian and European Union universities

## 🌍 Overview
This platform bridges academia by enabling:
- Professors to post research topics, details, and student requirements
- Students to apply and schedule interviews through the platform
- Rankings of universities and professors based on platform activity and engagement


## 🚀 Features
- Professor profiles & research topic listings
- Professor dashboard with an editable profile (photo, title, department, contact details, research interests)
- Student profiles & application system
- Interview scheduling interface
- University & professor activity-based rankings
- Admin interface for moderation & stats
- Multilingual UI — English and Uzbek (O'zbekcha), switchable from the header or Settings


## 🌐 Languages
The interface ships with English (`en`) and Uzbek (`uz`). The chosen language is
stored in a `locale` cookie so the server renders the correct language on the
first paint, and it is applied to the `<html lang>` attribute.

To add another language:
1. Create `frontend/lib/i18n/messages/<code>.ts` exporting a `Messages` object.
   TypeScript will list any key you have not translated yet.
2. Register it in `frontend/lib/i18n/messages/index.ts`.
3. Add the code to `LOCALES` and a label/flag to `LOCALE_META` in
   `frontend/lib/i18n/config.ts`.


## 🧱 Tech Stack
- **Frontend**: React, Next.js, TailwindCSS
- **Backend**: Node.js (API routes), possibly integrated with a NoSQL/SQL DB


## 📁 Folder Structure
├── frontend/ # Frontend source code (pages, components, styles)
├── backend/ # Backend routes (API handlers, DB logic, auth)
├── .gitignore # Ignored files and folders for Git
└── README.md # Project documentation

## 📦 Usage

You can build and run the entire platform using Docker Compose.

> [!IMPORTANT]
> Make sure to run all Docker commands **from the root folder** of the project  
> (the folder containing `compose.yaml`).


### Requirements

- You must have Docker installed
- For windows users - you must use WSL2
- You must also create an `.env` file 

The `.env` file's contents must be like so:
```
DB_USER=researchhub
DB_PASSWORD=<openssl rand -hex 32>
JWT_SECRET=<openssl rand -base64 32>
```
Replace each `<...>` with the output of that command. Never reuse example or local values in production.


### Build, Run and Stop the project
This command builds updated images and starts all services in the background:

```
docker compose up -d --build
```

This command shuts down all the services running in the background:

```
docker compose down
```

### Production: Use pre-built images (saves disk space on server)
Instead of building on the server, pull images from GitHub Container Registry:

1. Add to `.env`:
   ```
   GITHUB_OWNER=your-github-username
   DB_ADMIN_PASSWORD=<openssl rand -hex 32>
   ```

2. Create a [GitHub Personal Access Token](https://github.com/settings/tokens) with `read:packages` scope.

3. Log in to GHCR on the server:
   ```
   echo YOUR_TOKEN | docker login ghcr.io -u YOUR_USERNAME --password-stdin
   ```

4. Pull and run:
   ```
   docker compose -f compose.prod.yaml pull
   docker compose -f compose.prod.yaml up -d
   ```

> Images are built by GitHub Actions on push to `main`. Ensure at least one push has completed before pulling.

### Optional server setups
`compose.prod.yaml` runs the site on its own. These files add to it and are **off by default**:

| File | What it adds |
|---|---|
| `compose.live.yaml` | Restarts everything after a crash or reboot |
| `compose.demo.yaml` | Sample universities, professors, students and projects. Nobody can log in to the sample accounts |
| `compose.private.yaml` | Takes the site off the internet: plain HTTP, reachable only through an SSH tunnel |

To use any of them, list the files you want in the server's `.env`, separated by `:`, with `compose.prod.yaml` first. For example, a public demo:
```
COMPOSE_FILE=compose.prod.yaml:compose.live.yaml:compose.demo.yaml
```
Then run `docker compose up -d`, **without** `-f`, which would ignore that line.

To open a private site, run this on your computer, then visit http://localhost:8080:
```
ssh -N -L 8080:localhost:80 root@YOUR_SERVER_IP
```

To remove the sample data, take `compose.demo.yaml` out of `.env` first, then run:
```
docker rm -f demo-seed
docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$APP_DB_USER" -d appdb' < demo/remove.sql
```
This also deletes real applications to sample projects and real messages with sample accounts.

### HTTPS certificate
nginx won't start without a certificate. On a new server, point the domain at it, open port 80, and run this **before** starting the app:
```
apt install certbot
mkdir -p /var/www/certbot
certbot certonly --standalone -d usp.uz
```
Once the app is running and ports 80 and 443 are public, switch to automatic renewal without downtime:
```
certbot reconfigure --cert-name usp.uz --webroot -w /var/www/certbot --deploy-hook "docker exec nginx nginx -s reload"
```

### Restoring data on a new server
`db-init/` creates the non-superuser `DB_USER` only when the database volume is empty. Restore a reviewed, plain SQL dump (`pg_dump --no-owner --no-acl`) **before** starting the app:
```
docker compose -f compose.prod.yaml up -d --wait db
docker exec -i db sh -c 'psql -v ON_ERROR_STOP=1 --single-transaction -U "$APP_DB_USER" -d appdb' < dump.sql
docker compose -f compose.prod.yaml up -d
```

### First-time setup (production)
> [!WARNING]
> Until the first admin exists, anyone who can reach the site can claim that account. Keep ports 80 and 443 closed to everyone but you until this is done.

On a fresh deployment with no users, go to `/login` and click **Create first admin**. Enter email and password (min 8 characters) to create the initial admin account. This option is only available when no developers exist and is disabled after the first admin is created.

### Add admin via script (no hash needed)
To create or reset an admin without manually handling BCrypt hashes:

```bash
./backend/scripts/create_admin.sh admin@yourdomain.com yourPassword123
```

Requires Python 3 with bcrypt (`pip install bcrypt`). The script generates the hash and inserts the user.
