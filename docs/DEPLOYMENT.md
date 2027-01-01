# Deployment

## Cloudflare: game and room server together

```bash
npx wrangler login     # opens the browser once
npm run deploy         # prints the public https address
```

Check the result with the end-to-end tests (`E2E_URL` is the address printed above):

```bash
E2E_URL=https://your-address.workers.dev/ npm run test:e2e
```

In PowerShell: `$env:E2E_URL="https://your-address.workers.dev/"; npm run test:e2e`

### From GitHub

Create a Cloudflare API token that can edit Workers, and add two repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Each push to `main` then tests and deploys. Without them that step is skipped.

## Optional: game on GitHub Pages

1. Deploy the Worker as above.
2. In the repository settings, set Pages to build from GitHub Actions.
3. Add the repository variable `VITE_SERVER_URL` with the Worker's address.
4. Set `SITE_URL` to your Pages address and `ALLOWED_ORIGINS` in `wrangler.jsonc` to your Pages origin, such as `https://your-user.github.io`, and deploy the Worker again. In a fork this must be changed.
5. Run the *Deploy* workflow from the Actions tab.

## Settings

| Name | Where | Meaning |
| --- | --- | --- |
| `VITE_SERVER_URL` | build | Room server address. Empty: same origin as the page |
| `VITE_PUBLIC_URL` | build | Address used in the QR code. Empty: the page's own |
| `SITE_URL` | `wrangler.jsonc` | If set, pages opened on `workers.dev` redirect there. Empty to play on the Worker's own address |
| `ALLOWED_ORIGINS` | `wrangler.jsonc` | Origins that may use the room server, or `*` |

The game itself needs no secrets.
