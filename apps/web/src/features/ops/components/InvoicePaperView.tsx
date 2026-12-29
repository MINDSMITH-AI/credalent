import { Logo } from '@credalent/ui';
import type { InvoicePaper } from '../domain/invoicePaper.ts';
import { ReverseChargePlaceholder } from './ReverseChargePlaceholder.tsx';

/**
 * "PDF preview, A4" (A-InvoiceNew, A-InvoiceRC): the same words the PDF prints (domain/invoicePaper.ts). It is paper, so it keeps the
 * light theme's colours in the dark theme too (`data-theme="light"`). A draft says so above its number; the PDF's mark
 * across the page would be too faint to read here.
 */
export function InvoicePaperView({ paper, brand, label }: { paper: InvoicePaper; brand: string; label: string }) {
  const head = 'pb-2 text-start text-meta font-bold text-text-2';
  const number = 'py-2 text-end align-top tabular-nums whitespace-nowrap ps-3';
  return (
    <article
      aria-label={label}
      data-theme="light"
      className="flex flex-col gap-6 rounded-control border border-border bg-surface p-6 text-label font-normal text-text sm:p-10"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <Logo wordmark={brand} />
        <p className="flex flex-col text-end">
          {paper.watermark && <span className="font-bold">{paper.watermark}</span>}
          <span className="text-meta text-text-2">{paper.numberLabel}</span>
          <b>{paper.number}</b>
        </p>
      </header>
      <div>
        <h3 className="font-display text-section">{paper.title}</h3>
        {paper.watermark && <p className="text-text-2">{paper.watermark}</p>}
        {paper.state && <p className="text-text-2">{paper.state}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {paper.blocks.map(({ heading, lines }) => (
          <div key={heading} className="flex min-w-0 flex-col wrap-anywhere">
            <span className="text-meta font-bold text-text-2">{heading}</span>
            {lines.map((line, i) => (
              // Two address lines may read the same; the order never changes.
              // eslint-disable-next-line react/no-array-index-key
              <span key={i}>{line}</span>
            ))}
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-border-strong">
              {paper.columns.map((column, i) => (
                <th key={column} scope="col" className={i === 0 ? head : `${head} ps-3 text-end`}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paper.rows.map((row, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <tr key={i} className="border-b border-border">
                <td className="py-2 align-top">
                  <span className="block font-bold">{row.title}</span>
                  {row.detail && <span className="block text-meta text-text-2">{row.detail}</span>}
                </td>
                <td className={number}>{row.quantity}</td>
                <td className={number}>{row.unit}</td>
                <td className={number}>{row.vat}</td>
                <td className={number}>{row.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ms-auto flex w-full max-w-72 flex-col gap-1">
        {paper.totals.map(({ label: name, value }, i) => (
          <div
            key={name}
            className={`flex justify-between gap-4 ${i === paper.totals.length - 1 ? 'border-t border-border-strong pt-2 font-bold' : ''}`}
          >
            <dt>{name}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {paper.placeholder && <ReverseChargePlaceholder {...paper.placeholder} />}
      {paper.pay && (
        <div className="flex flex-col wrap-anywhere">
          <b>{paper.pay.heading}</b>
          {paper.pay.lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      )}
      <footer className="flex flex-col gap-1 border-t border-border pt-4 text-meta text-text-2 wrap-anywhere">
        {paper.contact && <span>{paper.contact}</span>}
        <span>{paper.footer}</span>
      </footer>
    </article>
  );
}
