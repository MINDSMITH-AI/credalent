import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, Card } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { trnText } from '../domain/invoicePaper.ts';
import { billingDetailsHref, type BillingDetails } from '../domain/invoices.ts';

/** How one customer is billed (AIV-P5-046): on its workspace page and beside its invoice. Every customer is in the UAE. */
export async function BillingDetailsCard({
  workspaceId,
  details,
  vatRateBp,
  filled = false,
}: {
  workspaceId: string;
  details: BillingDetails | null;
  vatRateBp: number | null;
  /** Beside an invoice: says where its Bill to comes from. */
  filled?: boolean;
}) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const k = 'ops.invoices.details';
  const rate = vatRateBp === null ? '' : t('ops.invoices.paper.rate', { rate: vatRateBp / 10_000 });
  return (
    <Card title={t(`${k}.title`)} level={2}>
      <div className="flex flex-col items-start gap-3 wrap-anywhere">
        {details ? (
          <div className="flex flex-col gap-1 text-body">
            {filled && <span className="text-meta text-text-2">{t('ops.invoices.page.filled')}</span>}
            <b>{details.legalName}</b>
            <span>
              {details.trn ? t(`${k}.taxLine`, { trn: trnText(details.trn), rate }) : t(`${k}.taxLineNoTrn`, { rate })}
            </span>
            <span>{t(`${k}.contact`, { name: details.contactName, email: details.contactEmail })}</span>
          </div>
        ) : (
          <p className="text-body text-text-2">{t(`${k}.missing`)}</p>
        )}
        <Link href={billingDetailsHref(workspaceId) as Route} className={buttonClassName('secondary')}>
          {t(details ? `${k}.edit` : `${k}.add`)}
        </Link>
      </div>
    </Card>
  );
}
