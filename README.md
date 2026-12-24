# Patra

Makes quotations, invoices, receipts, proposals, brochures, letters, certificates and reports as PDF, with the logo and colour of each product. Each PDF can have a QR code that shows if it is real. By AkashaVyom Labs.

## Put it on Cloudflare
1. Push this folder to a GitHub repository.
2. Cloudflare → Workers & Pages → Create → Import a repository. Name: `patra`. Build command: empty. Deploy command: `npx wrangler deploy`.
3. Open the Worker → Settings → Variables and Secrets → Add. Type: Secret. Name: `PASSCODE`. Value: your own passcode, 10 letters or more. Deploy.

The storage for the QR codes is made on the first deploy. Nothing else is needed.

## Where things are kept
| What | Where |
|---|---|
| Documents, products, company details, signature | Stored in Cloudflare (SQLite Durable Object) and cached in your browser. Requires signing in with `PASSCODE`. |
| Google Drive passcode | Only in the browser of your computer (never sent to Cloudflare). |
| PDFs | Your folder or downloads, and Google Drive if you want. |
| For each QR code: kind, number, date, name, amount, product, fingerprint of the file | Cloudflare. Never the PDF itself. |

People who have the code of a document can see the QR check page (`/v/:code`). Everything else requires signing in with `PASSCODE`.

A QR code has the address of the site in it. If the address changes, old QR codes stop working. So choose the address before you send documents.

## On your own computer
```
npm install
copy .dev.vars.example .dev.vars
npm run dev
npm test
```
