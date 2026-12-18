# Triggrr Batch 1 — implementation and local setup

Batch 1 targets the first 10 customers. It uses one React/Vite frontend, one FastAPI control-plane API, Supabase PostgreSQL for Triggrr business data, and your existing self-hosted n8n Community instance.

## Important architecture decisions

### Login and automation OAuth are separate
- Triggrr account login uses Supabase Auth. Google sign-in grants identity information only: openid, email and profile.
- Google automation connections use a second Google OAuth Web client owned by FastAPI. The customer separately approves Google Sheets or Gmail permissions.
- FastAPI stores Google access and refresh tokens encrypted using TOKEN_ENCRYPTION_KEY. The encryption key is kept only in the backend environment.
- n8n does not receive the customer's raw Google refresh token. It calls the Triggrr FastAPI token broker using a per-deployment workflow token.
- The initial broker supports Google Sheets read/append, Gmail read/send (with separate scopes), and Slack channel message posting.
- Slack authorization requests only the bot chat:write scope. The Triggrr app must be invited to any channel where it should post.

This avoids depending on unverified injection of external refresh tokens into native n8n credentials. n8n uses HTTP Request nodes to call the broker.

### Tenant and workflow isolation
- A signed-in portal user must be a member of an active Triggrr organization.
- Only organization owners/admins can initiate app authorization.
- FastAPI resolves the client organization from Supabase membership.
- n8n workflows authenticate with a random token issued for one deployment. Supabase stores only its SHA-256 hash.
- Internal workflow endpoints derive organization and service from that token. They do not accept a client-supplied organization ID.
- Each workflow must reserve one execution unit before doing work, then commit on success or release on failure.

## 1. Prepare the repository

Use branch: batch-1/client-portal-foundation.

Do not merge it to main until the checklist near the end passes.

Frontend:
- Node.js 18 or newer.
- From the repository root run npm install.
- Copy .env.example to .env.local.
- Set VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and VITE_API_BASE_URL.
- For local development use VITE_API_BASE_URL=http://localhost:8000.
- Start Vite with npm run dev. The configured Vite port is 3000.
- Important on Windows/Docker Desktop: the browser uses http://localhost:8000, but an n8n container calling a FastAPI process running on Windows must use http://host.docker.internal:8000 in its HTTP Request nodes. localhost inside the n8n container points back to the n8n container itself.

Never add a Supabase secret key or any OAuth client secret to a VITE_ variable.

## 2. Create and configure Supabase

1. Create a Supabase project.
2. In SQL Editor run, in this order:
   - supabase/migrations/202612150001_batch1_core.sql
   - supabase/migrations/202612160001_batch1_oauth_security.sql
3. Confirm both queries complete without errors.
4. In Auth settings configure the site URL and redirect allow-list:
   - http://localhost:3000/portal
   - http://localhost:3000/portal/reset-password
   - https://triggrrtech.com/portal
   - https://triggrrtech.com/portal/reset-password
   - https://www.triggrrtech.com/portal
   - https://www.triggrrtech.com/portal/reset-password
5. Enable Google as a Supabase Auth provider. Use the separate Google Web OAuth client created for Triggrr account sign-in (see section 3).
6. Invite a test account through Supabase Auth. Run and review supabase/scripts/provision_client_template.sql after replacing its sample email, organization and trial values.
7. For an invite-only launch, disable public sign-ups in Supabase Auth after confirming invited users can sign in. A session without an organization membership cannot access organization data, but disabling public sign-up reduces unwanted account creation.

The second migration adds encrypted integration-secret storage metadata, PKCE state fields, workflow-token hashes, audit logs and restricted table privileges.

## 3. Configure Google Cloud — create TWO OAuth Web clients

Use your existing Google Cloud project, but create two distinct Web OAuth client IDs. Do not reuse the automation OAuth client as the Supabase sign-in client.

### A. Triggrr account sign-in client
1. Configure Google Auth Platform branding, audience and data access.
2. Add only the identity scopes needed for login: openid, email and profile.
3. Create a Web application OAuth client.
4. Add your site origins, including http://localhost:3000, https://triggrrtech.com and https://www.triggrrtech.com, as authorized JavaScript origins.
5. In Supabase Dashboard → Authentication → Providers → Google, copy the callback URI Supabase displays.
6. Add that exact callback URI as an authorized redirect URI in this Google client.
7. Put this client ID and secret in the Supabase Google provider settings.
8. In Google Auth Platform → Branding, set the app name to Triggrr, upload the existing public/logo.png asset as the app logo, set a monitored support email, and add https://triggrrtech.com as the application homepage. Add your owned domain to Authorized domains and provide your Privacy Policy and Terms of Service URLs before production verification. Google controls what appears on its consent screen; this cannot be renamed from the React app. The app name/logo may require Google brand verification to appear for external production users.
9. Supabase's default Auth domain is why the Google screen currently says <project-ref>.supabase.co. To show a branded host such as auth.triggrrtech.com, configure a Supabase Custom Domain (paid add-on), add its callback URL to the Google OAuth client, and only then activate/use it. Keep the existing Supabase callback registered during the change.

### B. Triggrr automation client
1. Create a second Web application OAuth client in the same Google Cloud project.
2. For local testing, add this exact authorized redirect URI:
   http://localhost:8000/oauth/google/callback
3. Put this client ID and secret in backend/.env as GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.
4. Set GOOGLE_OAUTH_REDIRECT_URI to the exact redirect URI registered in Google Cloud.
5. Add the required Google APIs (Google Sheets API and Gmail API) to the project.
6. Configure the OAuth consent screen and test users. Before public use, complete any Google verification required for the scopes and publishing status you choose.

The automation flow requests:
- Google Sheets: https://www.googleapis.com/auth/spreadsheets
- Gmail send-only: https://www.googleapis.com/auth/gmail.send
- Gmail support inbox: https://www.googleapis.com/auth/gmail.readonly plus https://www.googleapis.com/auth/gmail.send
- Identity to display the connected account: openid, email, profile

The Sheets scope currently used is spreadsheets, which allows read/edit/create/delete across the user's Sheets files and is classified as sensitive. Google recommends drive.file for per-file access; adopting it would require a file-selection/Picker flow before the broker can access only selected spreadsheets. Gmail send is sensitive. AI Support Triage uses gmail.readonly (restricted) plus gmail.send; if restricted Gmail data is stored on or transmitted through Triggrr's server, Google requires a security assessment by an approved third party, generally annually. This is a launch/compliance gate, not just a code setting. The system does not request broad Gmail modify permission. Sources: https://developers.google.com/workspace/sheets/api/scopes, https://developers.google.com/workspace/gmail/api/auth/scopes, https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification.

Localhost OAuth is only suitable for testing on the same machine running FastAPI. A remote customer cannot send their browser to your laptop's localhost. Before the first external client connects an app, deploy FastAPI to a public HTTPS URL and register that exact public callback URI in the automation Google client.

### C. Slack workspace authorization client
1. Create a Slack app at https://api.slack.com/apps. Under OAuth & Permissions, add the bot scope chat:write.
2. Add the redirect URL http://localhost:8000/oauth/slack/callback for local testing. Before external client use, replace it with the public HTTPS FastAPI callback URL.
3. Add the bot token scope chat:write only. Do not add channel history, user list or other scopes for this initial integration.
4. Install the app to your test workspace and copy its Client ID and Client Secret into backend/.env as SLACK_CLIENT_ID and SLACK_CLIENT_SECRET.
5. For customer workspaces, open Settings → Manage Distribution and enable unlisted public distribution after completing Slack's checklist. External installations require a public HTTPS redirect URL. Marketplace listing is separate and not required for an unlisted pilot.
6. Enable token rotation in the Slack app. The backend stores access/refresh tokens encrypted and refreshes them before expiry. Batch 1 must run one FastAPI worker because its refresh lock is process-local.
7. A workspace admin connects Slack from the Triggrr portal. The Slack bot must be invited into the destination channel before it can post there.

The first Slack broker action sends a message to a channel ID supplied in the workflow. It does not read channels or users. Slack's chat.postMessage requires chat:write; the bot must be a member of the channel to post there. In the workflow, add an HTTP Request node to POST /internal/slack/chat/post with the deployment Header Auth credential and JSON body containing connection_id, reservation_id, channel_id and text. See Slack's official docs: https://docs.slack.dev/reference/methods/chat.postMessage/ and https://docs.slack.dev/authentication/using-token-rotation/.

## 4. Configure FastAPI

1. Create a Python virtual environment inside backend.
2. Install backend/requirements.txt.
3. Copy backend/.env.example to backend/.env.
4. Set the Supabase URL, publishable key and server-side secret key.
5. Generate a Fernet key:
   python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
   Put the result in TOKEN_ENCRYPTION_KEY. Back it up securely. Losing it makes stored Google and Slack tokens undecryptable.
6. Generate an admin key:
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   Put it in TRIGGRR_ADMIN_API_KEY.
7. Set the separate automation Google OAuth client ID, secret and callback URL. Also configure the Slack app Client ID, Client Secret and callback URL if you will use Slack.
8. Set FRONTEND_URL and CORS_ORIGINS to the actual frontend origin(s).
9. From the backend directory run:
   uvicorn app.main:app --reload --port 8000

Check http://localhost:8000/health. In development, interactive API docs are at /docs.

The Supabase secret key must exist only in the backend environment. Supabase secret keys bypass RLS, so FastAPI must perform its own user/organization authorization checks. Do not expose it in the frontend, n8n workflows or GitHub.

Rate limiting uses local in-memory storage by default. When running more than one FastAPI instance, set RATE_LIMIT_STORAGE_URI to a shared Redis URL so limits are shared between instances. For Batch 1, run a single FastAPI worker/process: the Slack refresh-token lock is process-local so simultaneous Slack refreshes are serialized. Before using multiple workers or API replicas, move this lock to a shared Redis lock or database lease as well.

## 5. Test client login and Google sign-in

1. Add the Supabase URL and publishable key to the frontend .env.local.
2. Ensure the invited test user exists and is a member of an active organization.
3. Open /portal/login.
4. Test email/password sign-in.
   - Google sign-in and email/password sign-in are separate Supabase methods. A user created by Google OAuth may not have a Supabase password set, even if that Google account has a password.
   - For a Google-only test account, enter its email on /portal/login and click Forgot password?; open the email link in the same browser; set a Triggrr password on /portal/reset-password; then test email/password sign-in with that new password.
   - If email/password still fails, check that the Email provider is enabled in Supabase Auth and inspect the actual Supabase Auth error in the browser Network response. Do not use the Google account password as the Triggrr password unless you explicitly set them to the same value.
5. Test Continue with Google.
6. Confirm an unassigned account receives an authorization error from the API rather than seeing another organization's information.
7. Test password reset using the redirect allow-list above.

Supabase's Google sign-in client is not the same OAuth client used for Google Sheets/Gmail authorization.

## 6. Test Google application authorization

1. Run the frontend locally and FastAPI locally on the same computer.
2. Open /portal/integrations while signed in as an organization owner/admin.
3. Choose an active service that supports the requested integration.
4. Click Connect Google.
5. Approve the requested scope in Google's consent screen.
6. Confirm the browser returns to the Integrations page and the correct account displays as Connected.
7. In Supabase, verify the integration connection row exists and the token row in integration_secrets contains encrypted ciphertext, not a raw token.
8. Never print or copy access/refresh tokens into chat, GitHub, n8n node JSON or browser logs.

Test Google Sheets, Gmail send-only, Gmail support-inbox and Slack workspace connections separately. Test the Disconnect action. It removes Triggrr's encrypted token record and attempts Google-side revocation; if Google revocation cannot be confirmed, the local connection is still disabled and the account owner should remove Triggrr from their Google Account permissions.

## 7. Provision one n8n workflow for a client

The first 10 deployments are intentionally manual. Do not share the n8n editor with customers.

1. In n8n, duplicate the approved master workflow for the client.
2. Activate the duplicated workflow and note its n8n workflow ID.
3. From a trusted admin machine, call POST /admin/deployments using X-Triggrr-Admin-Key. The JSON body contains the Supabase organization ID, client_service ID and n8n workflow ID.
4. The API returns a random workflow_token one time. Store it immediately in an n8n Header Auth credential:
   - Header name: X-Triggrr-Workflow-Token
   - Header value: the returned token
5. Attach that credential to the client's HTTP Request nodes. Never place the raw token directly in a workflow node parameter or client-visible UI.
6. If the token is lost, call the deployment provisioning endpoint again for the same client_service and workflow ID. This rotates/replaces the token; update the n8n credential immediately because the old token stops working.

The admin endpoint is protected by the separate TRIGGRR_ADMIN_API_KEY. Never call it from the browser.

## 8. Add the entitlement gate to each client workflow

At the beginning of every externally triggered or scheduled client workflow:

1. HTTP Request node:
   - POST http://host.docker.internal:8000/internal/executions/authorize while FastAPI runs on the Windows host. Replace the base URL with the VPS/private API service URL after migration.
   - Header Auth credential for that deployment
   - JSON body: idempotency_key must be a unique value for the execution, at least 8 characters.
   - Use a unique value such as workflow ID + execution ID + timestamp.
2. IF node: continue only when response allowed is true.
3. Store the returned reservation_id.
4. For Google Sheets/Gmail actions, call the broker endpoints below. Include reservation_id and the integration connection ID from the client's Integrations page.
5. On successful completion, POST /internal/executions/commit with the reservation_id.
6. On an error path, POST /internal/executions/release with the reservation_id.
7. If authorization returns false, stop processing and route an internal notification to Triggrr.

Broker actions available in this initial version:
- POST /internal/google/sheets/read
- POST /internal/google/sheets/append
- POST /internal/google/gmail/list (Gmail support connector only)
- POST /internal/google/gmail/get (Gmail support connector only)
- POST /internal/google/gmail/send
- POST /internal/slack/chat/post

Every broker request also requires the deployment's Header Auth credential and the same reservation_id. The Gmail send request also includes integration_kind set to gmail_send or gmail_support. Gmail list/get require the gmail_support connection. The API verifies that the reservation and Google connection belong to the deployment's organization and service. Do not pass an organization ID from the workflow. Reservations expire after two hours; a later authorize request reclaims stale reservations.

This first version intentionally uses FastAPI as the Google API broker. Gmail list/get uses the support-only read scope; Gmail send supports both send-only and support connections. The broker does not request broad Gmail modify permission. It does not create native Gmail/Sheets OAuth credentials in n8n. That keeps customer refresh tokens outside n8n and avoids relying on undocumented credential injection. Add more provider actions as explicit, narrow broker endpoints. Slack uses a separate Slack app OAuth flow and a minimal chat:write bot scope. The bot must be invited into the target channel. The broker endpoint is POST /internal/slack/chat/post; it accepts connection_id, reservation_id, channel_id and text. Slack tokens and refresh tokens are encrypted and remain server-side.

## 9. Local n8n Docker configuration

infra/n8n/docker-compose.yml uses the exact existing external volume: python_projects_n8n_data.

It binds n8n to 127.0.0.1:5678, so it remains local-only. Before replacing the current container:
1. Back up the volume.
2. Check whether the existing container explicitly sets N8N_ENCRYPTION_KEY.
3. If that environment variable exists, preserve the exact value in a local untracked Compose .env or override. Do not invent a new key.
4. Stop/remove only the existing n8n container, never the volume.
5. Start the new Compose configuration and verify all old workflows and credentials.

PowerShell volume backup, run from the folder containing the Compose file:
docker run --rm -v python_projects_n8n_data:/data -v "$($PWD.Path):/backup" alpine sh -c "tar -czf /backup/n8n_data_backup.tar.gz -C /data ."

Check whether an environment override exists without showing its value:
docker inspect n8n --format "{{range .Config.Env}}{{println .}}{{end}}" | Select-String '^N8N_ENCRYPTION_KEY='

Only after the backup and key check:
- docker stop n8n
- docker rm n8n
- docker compose up -d
- Check docker ps and open http://localhost:5678.

Never use docker compose down -v, docker volume rm, or docker rm -v. Keep the backup until workflows and credentials have been verified.

## 10. Before public launch

- Deploy FastAPI to a VPS or managed host with HTTPS. Set the public GOOGLE_OAUTH_REDIRECT_URI and update the Google automation OAuth client.
- Keep the n8n editor private. Expose only intended webhook URLs; do not expose port 5678 publicly.
- Put FastAPI and n8n on a private Docker network on the VPS. Do not use localhost between two separate containers; use the private service name/network.
- Set frontend VITE_API_BASE_URL to the public FastAPI HTTPS URL and add that domain to Vercel's Content-Security-Policy connect-src.
- Use Redis for rate-limit storage if multiple FastAPI instances are deployed.
- Run the n8n security audit: docker exec -it n8n n8n audit.
- Rotate any credentials or database password previously committed to Git history.
- Configure database backups and test a restore.
- Add a privacy policy, terms, client agreement and data-processing terms.
- Test cross-tenant access, revoked Google access, trial expiry, usage-limit exhaustion, duplicate requests and failed-workflow release paths.
- Review the current n8n license for the exact customer-facing product model before allowing clients to configure workflows.

## Completion criteria

Batch 1 is not production-ready merely because the portal renders. It is ready for the first client only after:
- Frontend build passes.
- Both Supabase migrations run successfully.
- Password and Google sign-in work for an invited account.
- A separate Google Sheets authorization works and refreshes after access-token expiry.
- Gmail send works with the approved test account.
- Gmail support inbox read/list/get works only with the read-only support connector and approved Google scopes.
- Slack workspace authorization succeeds and the bot can post only to a channel it has been invited to.
- One deployment token can only access one client's deployment.
- Trial/usage authorization blocks expired, suspended and exhausted services.
- Successful executions commit usage; failed executions release reservations.
- The local n8n volume and existing credentials remain intact.
- VPS, TLS, backups, monitoring, Google verification and privacy/legal launch tasks are completed.
