# Connecting the main website to Tools

Tools opens only for people sent by the main website. The main website signs a short-lived
token (a standard JWT) and sends the user to Tools with it. Tools checks the token, starts its
own session, and shows the main website's name and logo. Tools has no user database and stores nothing.

```
User clicks "Tools" on the main website
  → main website signs a token that lasts 60 seconds
  → browser posts it to https://TOOLS_ADDRESS/launch
  → Tools checks it and opens. Without a valid token, every page shows "Open Tools from your main website".
```

## 1. Register Tools on the main website

Give the main website two things:

| Setting | Value |
|---|---|
| Launch address | `https://TOOLS_ADDRESS/launch` |
| Shared secret | A random string of 32+ characters, e.g. `openssl rand -base64 48`. Set the same value as `LAUNCH_SECRET` in Tools. |

Keep the secret on the main website's **server only**. Never put it in browser JavaScript.

If the main website prefers to sign with a private key (RS256, ES256 or EdDSA), give Tools only the
public key as `LAUNCH_PUBLIC_KEY` (and `LAUNCH_ALG`). Tools then never holds anything that could create tokens.

## 2. Create the token (on the main website's server)

Any JWT library works. Use algorithm **HS256** with the shared secret.

| Claim | Required | Meaning |
|---|---|---|
| `exp` | yes | Expiry, Unix seconds. Make it **60 seconds** from now; Tools refuses tokens that last more than 10 minutes. |
| `iat` | yes | Issued at, Unix seconds. |
| `site_name` | recommended | Name shown in the Tools sidebar and "Back to …" button. Up to 80 characters. |
| `logo_url` | optional | `https://` address of the logo (PNG, SVG, JPG or WebP, under 1 MB). Tools fetches it on its server, so the browser never contacts another site. |
| `return_url` | optional | Where "Back to …" goes. Defaults to `MAIN_SITE_URL`. |
| `user_name` | optional | Shown in the header so staff can see who is signed in. |
| `sub` | optional | The main website's user id. |
| `iss`, `aud` | optional | Checked only if Tools sets `LAUNCH_ISSUER` / `LAUNCH_AUDIENCE`. |

Example payload:

```json
{
  "iat": 1762680000,
  "exp": 1762680060,
  "sub": "1234",
  "site_name": "Your Main Website",
  "logo_url": "https://your-main-site.example/logo.png",
  "return_url": "https://your-main-site.example/dashboard",
  "user_name": "Counter 1"
}
```

## 3. Send the user

Create a fresh token on every click, then post it. A form keeps the token out of browser history and server logs:

```html
<form method="post" action="https://TOOLS_ADDRESS/launch" target="_blank">
  <input type="hidden" name="token" value="THE_SIGNED_TOKEN">
  <!-- Optional: open a specific tool, e.g. /pdf-manager/merge or /psc-photo -->
  <input type="hidden" name="to" value="/">
  <button>Open Tools</button>
</form>
```

If only a link is possible, `https://TOOLS_ADDRESS/launch?token=THE_SIGNED_TOKEN` also works.

## What users see

| Situation | Result |
|---|---|
| Valid token | Tools opens, branded. The session lasts `SESSION_HOURS` (default 8). |
| Token older than its `exp` | "That link expired before it opened. Go back and choose Tools again." |
| Wrong signature or bad token | "We couldn't confirm the link came from your main website." |
| Tools opened directly or bookmarked | "For security, these tools only open from your main website." |
| Session ran out | "Your session has ended. Open Tools again from your main website." |

Every one of these pages has a "Go to main website" button.

## Ending access

Sessions are not stored anywhere, so they can't be revoked one by one. They end on their own after
`SESSION_HOURS`. Once someone loses access on the main website, they can't start a new one. To sign everyone
out at once, change `SESSION_SECRET` in Tools.
