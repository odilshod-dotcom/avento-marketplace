# Integration interfaces

| Interface | File | Status |
|-----------|------|--------|
| Notifications (email/SMS) | `notifier.js` | Log driver only. Plug a provider in via `setNotifier()`. |
| Payments | none | **Intentionally absent.** AVENTO is an intermediary: partners collect payment for their services. If AVENTO ever takes payments, integrate a licensed PSP (e.g. hosted checkout) — never handle card data on this server. |
| Insurance | none | Policies are issued by licensed insurers/brokers (the partners). AVENTO only records an application and, when the partner marks it *completed*, issues rewards. A future connector should report completion via the partner API or a signed webhook. |
