import { InvoiceError, invoiceRefSchema } from '@/features/ops/domain/invoices.ts';
import { getInvoicePdf, platformOperator } from '@/server/operator';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { log } from '@credalent/observability';

// An invoice's PDF (AIV-P5-050): the stored one of an issued invoice, or a draft drawn now. The request carries opaque ids
// only; nothing else in it is read. Its own policy check: a route handler does not go through the billing layout.
export async function GET(
  _request: Request,
  { params }: RouteContext<'/ops/billing/invoices/[workspaceId]/[id]/pdf'>,
): Promise<Response> {
  await platformOperator('subscription.change');
  const ref = invoiceRefSchema.safeParse(await params);
  let found = null;
  try {
    found = ref.success ? await getInvoicePdf(ref.data) : null;
  } catch (error) {
    if (!(error instanceof InvoiceError) || error.code !== 'reverse_charge_wording') throw error;
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    return new Response(t('ops.invoices.page.pdfHeld'), {
      status: 409,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
    });
  }
  if (!found) {
    // The opaque id only, and never text that is not an id.
    log.warn({ area: 'ops', 'invoice.id': ref.data?.id }, 'invoice pdf not found');
    return new Response(null, { status: 404 });
  }
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${found.number ?? 'draft-invoice'}.pdf"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
