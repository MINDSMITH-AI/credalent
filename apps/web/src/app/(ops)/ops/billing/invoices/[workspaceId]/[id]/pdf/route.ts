import { invoiceRefSchema } from '@/features/ops/domain/invoices.ts';
import { getInvoicePdf, platformOperator } from '@/server/operator';

// An invoice's PDF (AIV-P5-050): the stored one of an issued invoice, or a draft drawn now. The request carries opaque ids
// only; nothing else in it is read. Its own policy check: a route handler does not go through the billing layout.
export async function GET(
  _request: Request,
  { params }: RouteContext<'/ops/billing/invoices/[workspaceId]/[id]/pdf'>,
): Promise<Response> {
  await platformOperator('subscription.change');
  const ref = invoiceRefSchema.safeParse(await params);
  const found = ref.success ? await getInvoicePdf(ref.data) : null;
  if (!found) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${found.number ?? 'draft-invoice'}.pdf"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
