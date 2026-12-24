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
| Documents, products, company details, signature | Only in the browser of your computer. Use Settings → Backup. |
| PDFs | Your folder or downloads, and Google Drive if you want. |
| For each QR code: kind, number, date, name, amount, product, fingerprint of the file | Cloudflare. Never the PDF itself. |

People who have the code of a document can see these lines. Nobody can list the documents without the passcode.

A QR code has the address of the site in it. If the address changes, old QR codes stop working. So choose the address before you send documents.

## On your own computer
```
npm install
copy .dev.vars.example .dev.vars
npm run dev
npm test
```
