# Payments

Scope: deposits, withdrawals, processor webhooks (`apps/web/app/api/payments/**`).

- **Processor webhooks are the source of truth for deposits.** The webhook calls `record_deposit` with the processor's event id as the idempotency key. (initial commit)
- **Stripe is not the default.** It restricts paid-entry contests without explicit approval. The candidates are Paysafe, Nuvei and Worldpay. (initial commit)
