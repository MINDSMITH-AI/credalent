'use client';

// The cards under My business's chart (A-Biz.dc.html): who to talk to, what people buy, visit to sale and support.
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Hbar } from '@credalent/ui';
import Link from 'next/link';
import { TALK_TO, TRIAL_DAYS, type BusinessHomeView } from '../domain/businessHome.ts';
import { short } from '../domain/sales.ts';
import { Meta, More, Section, useHref } from './BusinessSection.tsx';
import { aed, Basis, useMonthName } from './SalesParts.tsx';

export function Talk({ view, canOpen }: { view: BusinessHomeView; canOpen: boolean }) {
  const t = useTranslations('ops.business.home.talk');
  const name = useMonthName();
  const minor = (view.talk ?? []).reduce((sum, c) => sum + c.minor, 0);
  if (!view.talk) {
    return (
      <Section title={t('none')}>
        <Basis kind="not-available" />
      </Section>
    );
  }
  return (
    <Section title={view.talk.length ? t('title', { count: view.talk.length }) : t('empty')}>
      <p className="text-meta text-text-2">{t('rule', { days: TRIAL_DAYS, count: TALK_TO })}</p>
      {minor > 0 && (
        <Meta>
          <span>{t('worth', { amount: aed(minor) })}</span>
        </Meta>
      )}
      {view.talk.length > 0 && (
        <ul>
          {view.talk.map((company) => (
            <li
              key={company.id}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2"
            >
              <div className="min-w-0">
                <b className="wrap-anywhere">{company.name}</b>
                <p className="text-meta text-text-2">
                  {company.reason === 'trial'
                    ? t('trial', {
                        day: Number((company.trialEndsOn as string).slice(8)),
                        month: name((company.trialEndsOn as string).slice(0, 7)),
                      })
                    : t('quiet')}
                  {company.reason === 'trial' &&
                    company.activeDays !== null &&
                    ` ${t('used', { days: company.activeDays })}`}
                </p>
              </div>
              {canOpen && (
                <Link
                  href={`/ops/workspaces/${company.id}`}
                  className={buttonClassName()}
                  aria-label={t('openNamed', { name: company.name })}
                >
                  {t('open')}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function Buys({ view }: { view: BusinessHomeView }) {
  const t = useTranslations('ops.business.home.buys');
  const tb = useTranslations('ops.business');
  const rows = view.buys?.filter((r) => r.minor > 0) ?? [];
  return (
    <Section title={t('title')}>
      {rows.length ? (
        <>
          <Meta />
          <Hbar
            rows={rows.map((r) => ({
              label: r.kind === 'plan' ? t('plan', { name: r.name }) : t(r.kind),
              value: r.minor,
              text: short(r.minor),
            }))}
            max={Math.max(...rows.map((r) => r.minor))}
            unavailableLabel={tb('notAvailable')}
          />
        </>
      ) : (
        <Basis kind="not-available" />
      )}
    </Section>
  );
}

function Line({ label, detail, value }: { label: string; detail?: string | undefined; value: string | null }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
      <div>
        <b>{label}</b>
        {detail && <p className="text-meta text-text-2">{detail}</p>}
      </div>
      {value === null ? <Basis kind="not-available" /> : <b className="text-card tabular-nums">{value}</b>}
    </div>
  );
}

export function Funnel({ view, real }: { view: BusinessHomeView; real: boolean }) {
  const t = useTranslations('ops.business.home.funnel');
  const tb = useTranslations('ops.business');
  const name = useMonthName();
  const href = useHref(real);
  const format = useFormatter();
  const { visits, signedUp, paying, percent, plusJoined } = view.funnel;
  return (
    <Section title={t('title')}>
      <Meta>
        <span>{t('meta', { month: name(view.month) })}</span>
      </Meta>
      <Line label={t('visits')} value={visits === null ? null : format.number(visits)} />
      <Line
        label={t('companies')}
        detail={signedUp === null ? undefined : t('signedUp', { signedUp, paying })}
        value={percent === null ? null : t('percent', { value: percent })}
      />
      <Line
        label={t('candidates')}
        detail={t('saw', {
          missing: tb('notAvailable'),
          joined: plusJoined === null ? tb('notAvailable') : String(plusJoined),
        })}
        value={null}
      />
      <More href={href('people')}>{t('more')}</More>
    </Section>
  );
}

export function Support({ view, real }: { view: BusinessHomeView; real: boolean }) {
  const t = useTranslations('ops.business.home.support');
  const name = useMonthName();
  const href = useHref(real);
  const { open, onTimePercent, costEach } = view.support;
  return (
    <Section title={t('title')}>
      <Meta>
        <span>{t('meta', { month: name(view.month) })}</span>
      </Meta>
      <Line label={t('open')} value={open === null ? null : String(open)} />
      <Line label={t('onTime')} value={onTimePercent === null ? null : t('percent', { value: onTimePercent })} />
      {view.money && <Line label={t('costEach')} value={costEach === null ? null : aed(costEach)} />}
      <More href={href('support')}>{t('more')}</More>
    </Section>
  );
}
