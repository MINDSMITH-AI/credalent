// Automatic notifications (AIV-P2-192), ported from A-NotifyRules.dc.html. Deviations:
// - 13 rules: "New sign-in from another place" is left out (the app does not know the place), and so is "Add a rule".
// - Each kind and limit says what the app does today: "Interview booked or moved" is "Needs you", not "Act now", "A
//   decision was made" is "Good to know", and only a limit that exists is named.
// - "AI limit is 80% used" is not built: it reads "Not yet available".
// - A switch is a labelled checkbox. Edited words change the title people read in the app; emails keep their own words.
import { useTranslations } from '@credalent/i18n/react';
import { fillWords, RULE_GROUPS, RULE_KEYS, ruleAt, WORDS_MAX } from '@credalent/notifications';
import {
  Button,
  Card,
  Checkbox,
  DataTable,
  Dialog,
  DialogClose,
  DialogFooter,
  Field,
  Note,
  Textarea,
  type DataTableColumn,
} from '@credalent/ui';
import type { RuleRowView, RulesActions } from '../domain/messages.ts';

type Row = RuleRowView & { actions: RulesActions };

function Name({ row }: { row: Row }) {
  return <span className="font-bold text-text">{useTranslations('ops.messages.rules')(`rule.${row.key}.name`)}</span>;
}
function Tell({ row }: { row: Row }) {
  return useTranslations('ops.messages.rules')(`rule.${row.key}.tell`);
}
function Kind({ row }: { row: Row }) {
  return useTranslations('ops.messages')(`kind.${ruleAt(row.key).kind}`);
}
function Limit({ row }: { row: Row }) {
  return useTranslations('ops.messages.rules')(`rule.${row.key}.limit`);
}
function Words({ row }: { row: Row }) {
  const t = useTranslations('ops.messages.rules');
  if (ruleAt(row.key).unbuilt) return null;
  return (
    <Button
      variant="secondary"
      aria-label={t('editNamed', { rule: t(`rule.${row.key}.name`) })}
      // The unbuilt rule, which has no words, returned above.
      onClick={() => row.actions.onEdit(row, t(`rule.${row.key as 'cv_received'}.words`))}
    >
      {t('edit')}
    </Button>
  );
}
function On({ row }: { row: Row }) {
  const t = useTranslations('ops.messages.rules');
  const { locked, unbuilt } = ruleAt(row.key);
  if (unbuilt) return t('unbuilt');
  if (locked) return t('locked');
  return (
    <Checkbox
      label={<span className="sr-only">{t(`rule.${row.key}.name`)}</span>}
      checked={row.enabled}
      disabled={row.actions.busy}
      onChange={(e) => row.actions.onSwitch(row, e.target.checked)}
    />
  );
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & {
  id: 'when' | 'tell' | 'kind' | 'limit' | 'words' | 'on';
})[] = [
  { id: 'when', cell: (row) => <Name row={row} /> },
  { id: 'tell', nowrap: true, cell: (row) => <Tell row={row} /> },
  { id: 'kind', nowrap: true, cell: (row) => <Kind row={row} /> },
  { id: 'limit', cell: (row) => <Limit row={row} /> },
  { id: 'words', nowrap: true, cell: (row) => <Words row={row} /> },
  { id: 'on', nowrap: true, actions: true, cell: (row) => <On row={row} /> },
];

export function NotificationRules({ rules, actions }: { rules: RuleRowView[]; actions: RulesActions }) {
  const t = useTranslations('ops.messages.rules');
  const tm = useTranslations('ops.messages');
  const tc = useTranslations('tableCards');
  const byKey = new Map<string, Row>(rules.map((r) => [r.key, { ...r, actions }]));
  const columns: DataTableColumn<Row>[] = cells.map((cell) => ({ ...cell, header: t(`columns.${cell.id}`) }));
  const editing = actions.editing;
  return (
    <div className="flex flex-col gap-5">
      {actions.error && !editing && <Note as="output" tone="err" lead={t(`errors.${actions.error}`)} />}
      {RULE_GROUPS.map((group) => (
        <Card as="section" level={2} key={group} title={t(`group.${group}`)}>
          <DataTable
            caption={t(`group.${group}`)}
            columns={columns}
            rows={RULE_KEYS.filter((key) => ruleAt(key).group === group).flatMap((key) => byKey.get(key) ?? [])}
            getRowId={(row) => row.key}
            emptyMessage={t('none')}
            stackBelow={{
              title: 'when',
              action: 'on',
              sortLabel: tc('sortLabel'),
              ascendingLabel: tc('ascending'),
              descendingLabel: tc('descending'),
            }}
          />
        </Card>
      ))}
      <Dialog
        title={editing ? t('editNamed', { rule: t(`rule.${editing.row.key}.name`) }) : ''}
        closeLabel={t('close')}
        open={editing !== null}
        onOpenChange={(open) => !open && actions.onClose()}
      >
        {editing && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              actions.onSave();
            }}
          >
            <Field
              label={t('words')}
              help={t('help', {
                count: editing.text.trim().length,
                max: WORDS_MAX,
                names:
                  ruleAt(editing.row.key)
                    .placeholders.map((p) => `{${p}}`)
                    .join(' ') || t('noNames'),
              })}
              error={actions.error && t(`errors.${actions.error}`)}
            >
              {(control) => (
                <Textarea {...control} rows={3} value={editing.text} onChange={(e) => actions.onText(e.target.value)} />
              )}
            </Field>
            <p className="text-meta text-text-2">{t('preview')}</p>
            <p className="rounded-control border border-border p-3 text-body font-bold break-words text-text">
              {fillWords(editing.text, { count: 3, job: t('sampleJob') })}
            </p>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">{tm('cancel')}</Button>
              </DialogClose>
              <Button type="submit" variant="primary" disabled={actions.busy}>
                {t('save')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>
    </div>
  );
}
