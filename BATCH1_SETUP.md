# Triggrr Batch 1 — Client Portal Foundation

## Included in this branch
- A separate /portal client login and dashboard experience using the existing Triggrr visual system.
- Supabase Auth client integration for invited client accounts.
- FastAPI foundation with Supabase Auth verification and organization-aware routes.
- Database migration for organizations, memberships, services, client service trials, integration metadata, n8n deployments, OAuth attempts and usage.
- Atomic service entitlement reservation, commit and release functions.
- A local n8n-only Compose file that preserves the existing Docker volume by exact name.

## Not yet enabled
Google/Slack OAuth callbacks, native n8n credential injection, automatic workflow deployment, client self-signup, billing and VPS deployment are intentionally not enabled. The integrations page reports that connection setup is in progress. We must complete and test the OAuth-to-n8n credential proof of concept against n8n 2.19.5 before enabling it.

## Frontend setup
1. Run npm install.
2. Copy .env.example to .env.local.
3. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
4. Set VITE_API_BASE_URL=http://localhost:8000.
5. Run npm run dev.

Never put a Supabase secret key in a VITE_ variable.

## Supabase setup
1. Create a Supabase project.
2. Run supabase/migrations/202612150001_batch1_core.sql in SQL Editor.
3. Invite a test user in Supabase Auth.
4. Edit and run supabase/scripts/provision_client_template.sql to create the organization, owner membership and trial service.
5. Add the password-reset URLs in Supabase Auth URL Configuration:
   - http://localhost:3000/portal/reset-password
   - https://triggrrtech.com/portal/reset-password
   - https://www.triggrrtech.com/portal/reset-password

## Backend setup
1. Create a Python virtual environment in backend.
2. Install requirements.txt.
3. Copy backend/.env.example to backend/.env.
4. Set Supabase URL, publishable key, server-side secret key and a long random INTERNAL_API_KEY.
5. Start the server from backend with uvicorn app.main:app --reload --port 8000.

The Supabase secret key is privileged and must remain on the server. The backend sends new sb_secret keys in apikey, not Authorization Bearer. It also supports a legacy service_role JWT key.

## Local n8n Compose migration
The standalone file infra/n8n/docker-compose.yml only manages n8n. It binds to 127.0.0.1:5678 and uses the existing external volume python_projects_n8n_data. It does not manage your other Docker services.

Before replacing your running container:
1. Back up the named volume.
2. Check whether N8N_ENCRYPTION_KEY is explicitly set on the current container. If it is, preserve the exact value in a local untracked .env and pass it through Compose. Do not reveal the value in chat or Git.
3. Stop and remove only the current n8n container (do not remove the volume).
4. Start the new Compose service.
5. Verify existing workflows and credentials.

PowerShell backup command (run from the folder containing docker-compose.yml):
docker run --rm -v python_projects_n8n_data:/data -v "$($PWD.Path):/backup" alpine sh -c "tar -czf /backup/n8n_data_backup.tar.gz -C /data ."

Check whether an environment override exists without displaying its value:
docker inspect n8n --format "{{range .Config.Env}}{{println .}}{{end}}" | Select-String '^N8N_ENCRYPTION_KEY='

Only after backup and key inspection:
- docker stop n8n
- docker rm n8n
- docker compose up -d
- Confirm http://localhost:5678 loads and existing credentials still work.

Never use docker compose down -v, docker volume rm, or docker rm -v. Keep the backup until verification is complete.

## Production note
The local Compose file intentionally binds only to localhost. For Google OAuth callbacks and external client webhooks, move FastAPI and n8n to a VPS with HTTPS before inviting real clients. Update N8N_HOST, N8N_EDITOR_BASE_URL and WEBHOOK_URL for the actual public hostname then; do not use localhost URLs in production.
