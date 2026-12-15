// AIV-P1-531: replace the Landing table with a keyboard-operated catalogue explorer. New published families get a generic prompt.
import { Card, Tile } from '@credalent/ui';
import {
  BookOpen,
  BrainCircuit,
  ChartNoAxesCombined,
  CloudCog,
  CodeXml,
  FlaskConical,
  FolderSearch,
  Handshake,
  Network,
  PanelsTopLeft,
  PenTool,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { column, sectionTitle } from '../domain/layout.ts';
import type { Selection } from './HowItWorks.tsx';
import { Reveal } from './Reveal.tsx';

const icons: Record<string, LucideIcon> = {
  software_engineering: CodeXml,
  qa_test_automation: FlaskConical,
  ai_llm_engineering: BrainCircuit,
  forward_deployed_engineering: Network,
  data_ml: ChartNoAxesCombined,
  devops_sre: CloudCog,
  product_management: PanelsTopLeft,
  product_design: PenTool,
  sales: Handshake,
  technical_writing_support: BookOpen,
};
type Props = Selection & {
  title: ReactNode;
  eyebrow: string;
  ask: string;
  unavailable: string;
  rows: readonly { key: string; family: string; evidence: string; question: string }[];
  request?: ReactNode;
};
export function RoleFamilies({ title, eyebrow, ask, rows, selected, select, unavailable, request }: Props) {
  const row = rows[selected] ?? rows[0];
  return (
    <section className="border-y border-border bg-surface" aria-labelledby="roles">
      <Reveal className={`${column} mk-block`}>
        <p className="mk-kicker">{eyebrow}</p>
        <h2 id="roles" tabIndex={-1} className={sectionTitle}>
          {title}
        </h2>
        {row ? (
          <>
            <div className="mk-roles">
              {rows.map((r, i) => {
                const Icon = (Object.hasOwn(icons, r.key) && icons[r.key]) || FolderSearch;
                return (
                  <button key={r.key} type="button" aria-pressed={r === row} onClick={() => select(i)}>
                    <Icon aria-hidden size={20} />
                    {r.family}
                  </button>
                );
              })}
            </div>
            <div aria-live="polite" aria-atomic>
              <Card
                key={row.key}
                flush
                className="mk-result mt-8"
                contentClassName="flex flex-col gap-5 p-6 md:flex-row md:p-9"
              >
                <Tile>
                  <FolderSearch size={24} />
                </Tile>
                <div className="flex-1">
                  <h3 className="text-section">{row.family}</h3>
                  <p>{row.evidence}</p>
                </div>
                <div className="flex-1 border-border-strong md:border-s md:ps-9">
                  <b>{ask}</b>
                  <p>{row.question}</p>
                </div>
              </Card>
            </div>
          </>
        ) : (
          <p className="mt-6 text-text-2">{unavailable}</p>
        )}
        {request && <div className="mt-5">{request}</div>}
      </Reveal>
    </section>
  );
}
