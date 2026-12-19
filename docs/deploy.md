# Deploying

The app is static: `npm run build` writes `dist/`, and a host only serves those files with the right headers. Two hosts serve it.

| Host | Role | Headers from | How it deploys |
|---|---|---|---|
| Cloudflare Workers Static Assets | Production, on the team's custom domain once it is connected | [`public/_headers`](../public/_headers), copied into `dist/` | Uploads the local `dist/`: `cf deploy ./dist` (`cf` 1.0.0 or later; config in [`cloudflare.config.ts`](../cloudflare.config.ts)) |
| Vercel | Previews of a commit, and the fallback if Cloudflare is down | [`vercel.json`](../vercel.json) | Builds the commit on Vercel's servers: `vercel deploy` (preview), or `vercel deploy --prod --skip-domain` and then `vercel promote` |

Until the custom domain is connected, `gesture-space-explorer.vercel.app` stays the public address. Neither host deploys on merge: Vercel's Git integration is not connected (`docs/decisions.md`, entry 20), and nothing in CI deploys.

## v2.7.0 exception

Vercel alone serves this release. Defer Cloudflare until the custom domain is ready. Keep both header files in the local release check. After owner approval, follow only the Vercel steps below. For step 4 use `npm run verify:hosts -- https://<vercel-staged-url> --version 2.7.0`. Before promotion, test camera startup and restart on real phones with the staged headers. After promotion, repeat the camera check and run `npm run verify:hosts -- https://gesture-space-explorer.vercel.app --version 2.7.0`.

## Rules

- **Every deploy needs the owner's approval**, previews included, on either host.
- **Deploy from a clean worktree of the commit or tag**, in a folder no other agent is using, after `npm ci`.
- **Both hosts serve the same tag after the v2.7.0 exception.** A release goes to both, and a host never serves a commit the other one doesn't, except a Vercel preview of a commit under test.
- **Don't share a `*.workers.dev` URL.** Its subdomain is the Cloudflare account's, so it can carry personal names. Use the custom domain, and turn the `workers.dev` route off once the domain serves `200` over HTTPS.

## Release steps

From a clean worktree of the tag (`vX.Y.Z`):

1. `npm ci`, then `npm run build`. The build's `postbuild` step fails if `dist/` contains MediaPipe's telemetry host.
2. `npm run release:check -- --tag vX.Y.Z`. It checks that `package.json`, `package-lock.json`, the top `CHANGELOG.md` heading and the tag agree. It also checks the self-only CSP and the privacy headers in both `vercel.json` and `public/_headers`, and that the two send them identically. Then it checks `dist/`.
3. Stage both hosts, after the owner approves:
   - Vercel: `vercel deploy --prod --skip-domain`. This builds the tag on Vercel and gives a staged URL without moving the production domain.
   - Cloudflare: `cf deploy ./dist`. This goes live at once, so until the custom domain is connected it only updates the `workers.dev` address.
4. `npm run verify:hosts -- https://<cloudflare-host> https://<vercel-staged-url> --version X.Y.Z`. For each host it loads `/` and every script the app can load. It fails if:
   - a page lacks the self-only CSP or the privacy headers, or they differ from this checkout's `vercel.json`;
   - a script is missing, not served as JavaScript, or contains MediaPipe's telemetry host;
   - the entry script doesn't contain the version;
   - the hosts serve different entry scripts (`/assets/index-*.js`).

   Vite names the entry after its contents, so one tag built on both sides gives the same name. A local build of `f99947e` gave the same `index-DrfiM3aC.js` that Cloudflare served from another machine's build. If the names differ for one tag, the builds differ: stop and find out why.
5. On a phone, open the staged Vercel URL and the Cloudflare address. Then `vercel promote <staged-url>`.

`verify:hosts` prints each host's `X-Robots-Tag` without judging it: Vercel adds `noindex` to every preview by itself.

## Rolling back

- **Cloudflare:** redeploy the previous tag's `dist/` from a clean worktree of that tag (steps 1 to 3), or roll back to the previous version in the Cloudflare dashboard (the Worker's Deployments).
- **Vercel:** `vercel rollback`, or `vercel promote <previous production deployment>`. Either puts back a deployment that was built for production, without rebuilding it. Promoting a preview deployment would rebuild it, which is why step 3 stages with `--prod --skip-domain`.

## Switching hosts

To move production from one host to the other, change the domain's DNS. Both hosts already serve the same build with the same security headers, so nothing else changes.

Moving between origins (`*.vercel.app` to the custom domain) is different. A browser keeps saved state per origin: settings, saved flights, AstroLife bookings and the camera permission. So someone who used the `vercel.app` address starts fresh on the new one. Keep `gesture-space-explorer.vercel.app` serving the app, without a redirect, for a while after the custom domain goes public.

## The two header files

`vercel.json` and `public/_headers` must send the same `Content-Security-Policy`, `Permissions-Policy`, `X-Content-Type-Options` and `Referrer-Policy`. `release:check` compares them, and `tests/securityHeaders.test.ts` compares every header path by path. Change both in the same pull request. A header meant for one host only, such as an `X-Robots-Tag: noindex` on Vercel once Cloudflare is production, needs a matching exception in that test.
