# Feedback service

A Cloudflare Worker behind the panel's **Feedback** button. It receives the
form and sends it as an email to the Olobase project. It stores nothing.

Only the Olobase project runs it, at `feedback.olobase.org`. An installation
that wants the messages itself can run its own copy (change the addresses in
`wrangler.jsonc`) and set `OLOBASE_FEEDBACK_URL`; `off` hides the button.

## Deploy

1. In the Cloudflare dashboard, under Email Routing, the mailbox that gets the
   messages must be a verified destination address.
2. In this folder:

   ```bash
   npx wrangler login
   npx wrangler deploy              # also creates the DNS record of the address
   npx wrangler secret put TO       # the verified mailbox, not a routed address
   ```

## Test

```bash
node --test test/*.test.mjs
```
