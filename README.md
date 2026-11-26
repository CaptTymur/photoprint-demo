# Photo print ordering — demo

Interactive demo of online photo-print ordering for a photo lab (Kodak Express, 79A Vazha-Pshavela Ave, Tbilisi).
**It is a prototype for presentation, not an official site and not a production system.**

- Test data only. Sample pictures are drawn by code; do not upload personal photos.
- Payment is simulated: no bank is contacted, no card data is sent or stored.
- Emails are simulated: the "demo mailbox" shows what the customer would receive.
- Prices and formats are placeholders until confirmed by the workshop (`js/config.js`).

## Two connected paths, one order model

**Customer:** welcome → format → paper → photos and quantities → price → contact email → simulated Bank of Georgia payment → confirmation with order number → live order status.

**Staff:** order list with payment status and parameters → files for printing (single JPEG or ZIP) → "start printing" → "ready for pickup" (customer is notified with the same order number) → "collected".

Interface languages: Georgian (default), English, Russian.

## Storage modes

| Mode | When | What is shared |
|---|---|---|
| Single device | `dbUrl: null` in `js/config.js` | Customer and staff tabs of the same browser (IndexedDB + BroadcastChannel) |
| Shared room | `dbUrl` points to a Firebase Realtime Database | Any devices opened with the same `?room=` link (REST + EventSource) |

Shared rooms are capability links: data lives under an unguessable room id and rooms cannot be listed (`database.rules.json`). This is a demonstration store, not the workshop's production storage and not real protection of the staff desk.

## What a production version needs

- Bank of Georgia Payment Gateway: merchant contract and credentials, plus a small server (create order, verify signed callback, check receipt). The secret cannot live in a browser, so a static site alone is not enough.
- Real email delivery, password-protected staff desk, durable storage of original files, real prices and product range.

## Run locally

```
python3 -m http.server 8777
```

No build step, no dependencies besides a QR-code script and web fonts loaded from public CDNs.
