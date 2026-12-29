import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, Card } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { taxNumberKey, trnText } from '../domain/invoicePaper.ts';
import { billingDetailsHref, type BillingDetails, type CustomerVat } from '../domain/invoices.ts';

/** How one customer is billed (AIV-P5-046, AIV-P5-074): on its workspace page and beside its invoice. */
export async function BillingDetailsCard({
  workspaceId,
  details,
  vat,
  filled = false,
}: {
  workspaceId: string;
  details: BillingDetails | null;
  vat: CustomerVat;
  /** Beside an invoice: says where its Bill to comes from. */
  filled?: boolean;
}) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const k = 'ops.invoices.details';
  const words = {
    country: vat.country,
    vat: vat.treatment
      ? t(`ops.countries.treatment.${vat.treatment}`, { rate: (vat.rateBp ?? 0) / 10_000 })
      : t(`${k}.vatNone`),
  };
  return (
    <Card title={t(`${k}.title`)} level={2}>
      <div className="flex flex-col items-start gap-3 wrap-anywhere">
        {details ? (
          <div className="flex flex-col gap-1 text-body">
            {filled && <span className="text-meta text-text-2">{t('ops.invoices.page.filled')}</span>}
            <b>{details.legalName}</b>
            <span>
              {details.trn
                ? t(`${k}.taxLine`, {
                    ...words,
                    tax: t(taxNumberKey(details), { value: trnText(details.trn, details.countryKey) }),
                  })
                : t(`${k}.taxLineNoTrn`, words)}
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
