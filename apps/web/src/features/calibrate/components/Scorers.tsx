import { useTranslations } from '@credalent/i18n/react';
import { Card, CardHead, Chip, Empty, Kpi, StatusBadge, Tile } from '@credalent/ui';
import { FileText, TriangleAlert, Users } from 'lucide-react';
import { Score } from '@/features/ranking';
import { agreementOf, scorersAgree, type CalibrateData, type View } from '../domain/calibrate.ts';

type Ready = Extract<CalibrateData, { status: 'ready' }>;

/**
 * R-Calibrate's three Kpis and "Where scorers differ" (AIV-P1-513), from the views people recorded on the six. Every
 * figure is observed and says so; with nobody double-scored, "Scorers agree" has no figure and the table is an Empty
 * state saying what will appear (AGENTS.md 1.7).
 */
export function Scorers({ data }: { data: Ready }) {
  const t = useTranslations('calibrate');
  const percentSign = useTranslations('rubric')('percentSign');
  const { double, percent, gap } = scorersAgree(data.cards);
  const words = {
    basis: 'observed' as const,
    basisLabel: t('scorers.observed'),
    notAvailableLabel: t('scorers.notAvailable'),
  };
  const view = (v: View) => t(`views.${v}`);
  return (
    <>
      {/* .cr-g4: four columns on a wide screen, as the board draws its three Kpis. */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Kpi
          {...words}
          label={t('scorers.agree')}
          value={percent === null ? null : String(percent)}
          unit={percentSign}
          icon={
            <Tile>
              <Users size={18} aria-hidden="true" />
            </Tile>
          }
          detail={percent === null ? t('scorers.agreeNone') : t('scorers.agreeDetail', { count: double })}
        />
        <Kpi
          {...words}
          label={t('scorers.gap')}
          icon={
            <Tile tone="warn">
              <TriangleAlert size={18} aria-hidden="true" />
            </Tile>
          }
          value={double === 0 ? null : gap ? (gap.card.name ?? t('unnamed')) : t('scorers.noGap')}
          detail={gap ? gap.views.map(view).join(' · ') : double > 0 ? t('scorers.noGapDetail') : undefined}
        />
        <Kpi
          {...words}
          label={t('scorers.version')}
          icon={
            <Tile>
              <FileText size={18} aria-hidden="true" />
            </Tile>
          }
          // Null: the six were ranked on a version that is no longer the approved one; say so, never "not available".
          value={data.rubric ? String(data.rubric.version) : t('scorers.versionChanged')}
          detail={
            data.rubric
              ? data.rubric.approvedAt && t('scorers.versionDetail', { at: data.rubric.approvedAt })
              : t('scorers.versionChangedDetail')
          }
        />
      </div>
      <Card as="section" flush aria-labelledby="calibrate-differ">
        <CardHead id="calibrate-differ" level={2} title={t('scorers.title')} />
        {double === 0 ? (
          <Empty title={t('scorers.emptyTitle')}>{t('scorers.emptyBody')}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table aria-labelledby="calibrate-differ" className="w-full min-w-190 border-collapse text-start text-body">
              {/* The header is the DataTable's (bg-surface-subtle, label type), as this table's columns are the scorers'. */}
              <thead className="bg-surface-subtle text-label font-bold text-text-2">
                <tr>
                  <th scope="col" className="px-3 py-3.5 text-start first:ps-6 last:pe-6">
                    {t('scorers.candidate')}
                  </th>
                  <th scope="col" className="px-3 py-3.5 text-start first:ps-6 last:pe-6">
                    {t('scorers.you')}
                  </th>
                  {data.others.map((o) => (
                    <th key={o.userId} scope="col" className="px-3 py-3.5 text-start first:ps-6 last:pe-6">
                      {o.name}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-3.5 text-start first:ps-6 last:pe-6">
                    {t('scorers.credalent')}
                  </th>
                  <th scope="col" className="px-3 py-3.5 text-start first:ps-6 last:pe-6">
                    {t('scorers.agreement')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.cards.map((card) => {
                  const state = agreementOf(card);
                  return (
                    <tr key={card.candidateId} className="border-t border-border">
                      <th scope="row" className="px-3 py-3.5 text-start font-bold text-text first:ps-6">
                        {card.name ?? t('unnamed')}
                      </th>
                      {[
                        { id: 'you', v: card.view },
                        ...data.others.map((o, i) => ({ id: o.userId, v: card.others[i] ?? null })),
                      ].map(({ id, v }) => (
                        <td key={id} className="px-3 py-3.5 text-text">
                          {v ? view(v) : <span className="text-text-2">{t('scorers.noView')}</span>}
                        </td>
                      ))}
                      <td className="px-3 py-3.5">
                        <Score compact score={{ backed: card.backedScore, upTo: card.backedScore }} />
                      </td>
                      <td className="px-3 py-3.5 pe-6">
                        {state === 'agree' || state === 'discuss' ? (
                          // Status colour with its icon and word (DESIGN.md).
                          <StatusBadge
                            status={state === 'agree' ? 'supported' : 'needsValidation'}
                            label={t(`scorers.states.${state}`)}
                          />
                        ) : (
                          <Chip>{t(`scorers.states.${state}`)}</Chip>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
