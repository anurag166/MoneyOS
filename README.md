# MoneyOS

MoneyOS is a private personal expense tracker. Add an expense manually or scan a UPI QR code, enter a purpose, and open a compatible UPI app. Once you have checked the result in your payment app, return to MoneyOS to confirm and save the expense. A pending draft survives a reload in the same browser tab.

Camera scanning and QR-image uploads decode on the device. Camera access depends on the browser and its permissions. Pasting a UPI link is also supported. MoneyOS opens a UPI payment link and relies on manual confirmation because the browser does not receive a verified bank payment status. No real UPI payment is needed for testing the tracker.

Use the Accounts menu to add bank account nicknames and optionally the last four digits. Choose the payment account during manual entry or UPI confirmation. The account selector records which account you used. Your UPI app controls which account sends the payment.

History supports monthly and all-time views, account filtering, and search by purpose or merchant. Spending totals and breakdowns follow the period and account selection. Search narrows the transaction list. The breakdown compares with the prior month when there is earlier data and groups spending by purpose and account.

History includes existing legacy expense entries as read-only records. Newly recorded expenses can be edited or deleted. The legacy financial records are kept in the database.

## Run locally

Node.js 22.13 or newer and the standard tar utility are required.

```sh
npm ci
npm run dev
npm test
```

Open http://127.0.0.1:3000. The development server uses a local SQLite database and simulated identity. See `.env.example` for overrides.

## Production

`npm run build` creates the Cloudflare Worker artifact under `dist`. The private ChatGPT Sites gateway authenticates users and the D1 binding stores user-scoped records. Expense writes use integer paise and optimistic revision checks in an atomic database batch. The existing schema requires no additional migration for the simplified expense collection.

## Deploy the app with Vercel, Render, and MongoDB Atlas

GitHub Pages cannot run the expense API. This deployment uses Vercel for the static interface, Render for the API, and Atlas for persistent storage. MongoDB can be hosted separately from Vercel and Render as long as the Render API can reach it.

1. Import the repository into Vercel. Set `MONEYOS_API_URL` to `https://moneyos-api.onrender.com`, then deploy. If Render later assigns a different hostname, update this variable and redeploy.
2. Create an Atlas database user with access only to the `moneyos` database. Configure Atlas Network Access to allow connections from Render. Restrict access to Render's outbound addresses when available; if your Render plan has dynamic outbound addresses, use Atlas's `0.0.0.0/0` rule only with a dedicated least-privilege database user and strong password.
3. In Render, create a Blueprint from this repository and use `render.yaml`. Set `MONGODB_URI`, `MONEYOS_USERNAME`, `MONEYOS_PASSWORD`, `MONEYOS_SESSION_SECRET`, and `MONEYOS_ALLOWED_ORIGINS` in the API service environment. Use the Atlas connection string for `MONGODB_URI`, a unique password of at least 16 characters, a random session secret of at least 32 characters, and the exact Vercel production origin for `MONEYOS_ALLOWED_ORIGINS`. Generate a session secret locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`; never commit or share it.
4. If Render assigned a hostname other than `moneyos-api.onrender.com`, update `MONEYOS_API_URL` in Vercel to the actual API URL and redeploy. Keep the Render CORS origin set to the exact Vercel production origin.

The API stores each ledger item as a MongoDB document and uses a workspace revision plus a MongoDB transaction to preserve atomic updates. One MongoClient is reused by the long-running Render process with the driver's defaults; monitor Atlas `connections.current` and Render instance counts before considering pool changes. Sign-in tokens are held only for the current browser session. Existing SQLite, D1, or ChatGPT Sites records are not automatically copied into Atlas; export and migrate them separately if needed. The free Render service may sleep when idle, so its first request after inactivity can take longer.

## Self-host on your own server

Use a server with Node.js 22.13 or later, a persistent writable directory, and an HTTPS reverse proxy such as Caddy. The standalone version uses SQLite and password authentication for a single owner. It needs no ChatGPT account or cloud database. This source package contains application files only. A new standalone database starts empty.

1. Extract the archive into an application directory. Run `npm ci` and `npm run build`.
2. Copy `.env.example` to `.env` and restrict the file permissions (for example, `chmod 600 .env`). Set `MONEYOS_ORIGIN` to your HTTPS URL with no trailing slash, choose a username, and set a unique password of at least 16 characters. Set `MONEYOS_DB_PATH` to a location on persistent storage.
3. Run `npm start` from the application directory. Configure your process manager to run it as a regular user and restart it after a reboot.
4. Route HTTPS requests to the loopback listener. A minimal Caddy configuration, with your domain substituted, is:

   ```caddyfile
   expenses.example.com {
       reverse_proxy 127.0.0.1:3000
   }
   ```

5. Open the HTTPS address and use the username and password from `.env`. HTTPS protects your credentials and enables camera scanning on compatible browsers. Keep the SQLite file and `.env` outside any static web root. For a file-level database backup, stop MoneyOS before copying the SQLite file.

Shared static hosting alone cannot run the expense API. Use a host capable of running a Node.js process with persistent disk. The SQLite file on a self-hosted instance is separate from your existing ChatGPT Sites ledger.
