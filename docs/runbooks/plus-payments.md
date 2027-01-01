# Taking payments for Plus (Stripe)

A candidate pays AED 49 a month for Plus on Stripe's own page (AIV-P4-004); Stripe then tells Credalent through a signed webhook, and only that grants Plus (AIV-P4-005). How the code works: [`modules/billing/README.md`](../../modules/billing/README.md).

**Plus is not on sale (AIV-P1-802):** no Plus tool is built, so `PLUS_ON_SALE` (`apps/web/src/features/candidate-plus/domain/checkout.ts`) is off. No button leads to the payment page, which sends to `/candidates/plans`, and the payment action refuses a new purchase; a failed renewal can still be paid, and cancelling, resuming and the webhook work as before. The steps and hand checks below that buy Plus apply once it is on.

Until both keys are set, the webhook answers 503 and nothing can be paid. The candidate site itself must be open (`PILOT_MODE=off`).

**Never commit a key, not even a test one** (AGENTS.md 1.11). Dev and test use Stripe **test mode** keys only.

## On dev (the owner)

Give each environment its own Stripe sandbox. Two that share one receive each other's events and log "paid subscription matches no account" for healthy subscriptions.

1. **Stripe, test mode, Developers > API keys:** copy the secret key.
2. **Stripe, test mode, Developers > Webhooks, add an endpoint:** `https://<dev host>/api/webhooks/stripe`, with exactly these events: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`. Copy its signing secret.
3. **Key Vault:**

   ```sh
   az keyvault secret set --vault-name <vault> --name stripe-secret-key --value '<secret key>' -o none
   az keyvault secret set --vault-name <vault> --name stripe-webhook-secret --value '<signing secret>' -o none
   ```

4. **Turn it on:** `export STRIPE_ENABLED=true`, then the what-if and the apply as in [environments.md](environments.md). The what-if should show only the web app changing: two secrets and two settings. **Pass `STRIPE_ENABLED` on every later apply**, or that apply turns payments off.
5. **Stripe, Settings > Customer emails:** turn on "Successful payments" if Stripe should email receipts (live mode only; test mode sends none).
6. **Stripe, Settings > Billing > Subscriptions and emails > Manage failed payments:** when all retries fail, choose **cancel the subscription**, so an unpaid Plus ends. **Do not skip this:** a subscription Stripe leaves unpaid has nothing open to pay and blocks buying Plus again.

## Try it by hand (test mode)

Any later expiry date, any security code, any name; use an `@example.com` email.

| Card                  | What should happen                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `4242 4242 4242 4242` | Back on Credalent: "Confirming your payment", then "Payment received. You are on Credalent Plus."                |
| `4000 0000 0000 0002` | Declined: Stripe's page says so and lets you try again. Your plan stays Free.                                    |
| `4000 0025 0000 3155` | Stripe asks for 3-D Secure; Plus starts only once you complete it.                                               |
| `4000 0000 0000 0341` | The first payment succeeds and the next one fails: with a Stripe test clock, "Payment failed" and its email come |

After paying a failed renewal with another card, check in Stripe that the new card is the **subscription's** default payment method, so the next renewal uses it.

Then check: the audit log at `/ops/audit` has "A candidate’s Plus changed after a Stripe payment event"; opening the payment page again sends you to My applications with "You are already on Plus"; **Resend** on an event in Stripe changes nothing.

## Cancelling and deleting

A candidate cancels or resumes at `/candidates/plus` ("Manage plan" on My applications); a cancelled Plus runs to the end of the paid month. Deleting the account ends Plus at once, without a refund, deletes the customer at Stripe (their email and card; Stripe may keep the payment records the law requires of it), closes a payment page left open, and deletes nothing if Stripe cannot be reached. **Never remove the Stripe keys while people pay:** without them nothing can be cancelled, and a candidate who has ever paid, or who once opened the payment page and did not finish, cannot delete their account until the keys are back. Cancelling the subscriptions in Stripe stops the charges, but deletions still wait for the keys.

## Locally

Put `STRIPE_SECRET_KEY` (test mode) and `AUTH_URL=http://localhost:3000` in `.env.local`, then forward events with the [Stripe CLI](https://docs.stripe.com/stripe-cli):

```sh
stripe login
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

`stripe listen` prints a signing secret: put it in `.env.local` as `STRIPE_WEBHOOK_SECRET` and restart the web app. `stripe trigger` makes subscriptions Credalent did not create, so they are acknowledged and ignored; pay on the page instead.

## When something is wrong

- **"Confirming your payment" never ends:** Stripe, Developers > Webhooks shows the deliveries. 400 is a wrong signing secret; 500 is in our logs under `area: stripe-webhook`; 503 is a missing key. Fix it and Stripe's next retry (for up to three days), or **Resend**, starts Plus.
- **The log line "paid subscription matches no account":** someone is paying for a Plus no account here holds. Find the subscription in Stripe by the event's time and make sure no other environment uses that Stripe account; then refund it and cancel it. The event is not stored, so once the row is put right **Resend** applies it.
- **The log line "payment for an ended subscription":** an invoice was paid for a Plus that is over. It carries Stripe's event id and subscription id: open the subscription in Stripe. If the payment came after the subscription ended, or the candidate got nothing for it, refund it. If it came before (a last payment whose event was late, or an account deleted just after paying), nothing is owed.
