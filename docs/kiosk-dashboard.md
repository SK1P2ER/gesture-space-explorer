# Staff kiosk dashboard

The dashboard counts enrolled kiosks seen in the last 90 seconds. Staff enroll a kiosk from the browser profile that will run the Explorer and give it a station label such as `kiosk-01`. Reusing a label rotates its credential and counts that kiosk once. The credential expires after eight hours. Staff can revoke it immediately on `/staff`. When dashboard requests fail, kiosk camera controls and missions continue independently.

## Local checks

Use the repo Node version and run `npm ci`, `npm run build`, then `npm run test:kiosk-worker`. The test starts a local Cloudflare runtime and uses fixture signing keys to exercise the staff token checks. Set `GSE_TEST_EXPIRY=1` before that test to also exercise the live 90-second expiry. No Cloudflare account is needed.

To build the kiosk client for a local preview, set `VITE_KIOSK_PRESENCE_ORIGIN=http://localhost:8791` before `npm run build`. The worker config is `wrangler.kiosk.jsonc`. For an Access-backed environment, set the worker's `KIOSK_ORIGIN` to the same origin, `ACCESS_ISSUER` to the Access team HTTPS URL, and `ACCESS_AUD` to the staff application's audience tag. Use an Access policy that grants access only to the staff group for `/staff`, `/staff/*` and `/api/stats`. The Worker verifies the signed identity token separately.

## Before enabling an exhibit

Attach the canonical custom domain to this Worker and use the same artifact on both hosts. The same-origin browser gate requires the configured origin, the kiosk flag and the enrollment marker. The Worker requires the separate HTTP-only enrollment credential to accept a heartbeat. Configure an edge request cap on `/api/presence` sized for the shared venue connection, apply the account's data-retention policy, and check that request logs, traces and exports are disabled for kiosk requests. The existing static deployment configuration is separate from this backend configuration.
