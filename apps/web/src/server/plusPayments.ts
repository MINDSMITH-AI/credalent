import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { PlusPayments } from '@credalent/billing';
import { createPlusPayments, stripeGateway } from '@credalent/billing/composition';
import type { Tx } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { queueAccountEmail } from '@credalent/notifications/composition';
import { PLUS_CHECKOUT, PLUS_PAID } from '@/features/candidate-plus/domain/checkout.ts';
import { getIdentity } from './auth';
import { clock } from './clock';
import { getDb } from './db';
import { env } from './env';
import { getNotifications } from './notifications';

/** "Update your card" (AIV-P4-005), in the event's transaction. Nothing where sending is off. */
export async function plusPaymentFailedEmail(tx: Tx, accountId: string): Promise<void> {
  const outbound = getNotifications();
  if (!outbound) return;
  const to = (await getIdentity().getUser(accountId, { tx }))?.email;
  if (!to) return;
  await queueAccountEmail(outbound.notifications, tx, {
    template: 'plus-payment-failed',
    accountId,
    to,
    causedBy: uuidv7(),
    link: `${outbound.origin}${PLUS_CHECKOUT}`,
  });
}

let payments: PlusPayments | undefined;

/**
 * Paying for Plus through Stripe (AIV-P4-004, docs/runbooks/plus-payments.md); null until its two keys and the public
 * origin are set: nothing can be bought here and the webhook answers 503.
 */
export function getPlusPayments(): PlusPayments | null {
  const { STRIPE_SECRET_KEY: secretKey, STRIPE_WEBHOOK_SECRET: webhookSecret, AUTH_URL: origin } = env();
  if (!secretKey || !webhookSecret || !origin) return null;
  return (payments ??= createPlusPayments(
    getDb(),
    createAudit(getDb(), clock),
    stripeGateway({
      secretKey,
      webhookSecret,
      page: async () => ({
        productName: (await getTranslations(defaultLocale, defaultTimeZone))('candidate.plus.productName'),
        paidUrl: new URL(PLUS_PAID, origin).href,
        backUrl: new URL(PLUS_CHECKOUT, origin).href,
      }),
    }),
    plusPaymentFailedEmail,
    clock,
  ));
}
