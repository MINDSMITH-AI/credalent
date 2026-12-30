import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Dialog, DialogFooter, Field, Textarea } from '@credalent/ui';
import { PenLine } from 'lucide-react';
import { DESCRIPTION_MAX, type DataRequestsModel } from '../domain/privacyRequest.ts';

// AIV-P5-061: "Correct my data" (no export button: nothing makes the file, AIV-P5-071, #1391, is closed as not planned, and until it is reopened a copy is
// made by hand when someone asks through the Contact page), beside "Delete my account and data" under My applications. No
// artboard draws it (CDash has no settings): a level-2 card like the one below it. The ticket names "the candidate
// site's privacy page": a signed-in candidate's deletion is here, and "Ask us to delete your data" is the page an email
// opens for someone without an account.

export function DataRequests({ model }: { model: DataRequestsModel }) {
  const t = useTranslations('candidate.dataRequests');
  // The answer to a correction stays in the dialog while it is open, and on the card otherwise.
  const answer = model.result && (
    <output className="block text-body font-bold text-text">{t(`result.${model.result}`)}</output>
  );
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col items-start gap-3">
      <p className="max-w-[62ch] text-meta text-text-2">{t('body')}</p>
      <div className="flex flex-wrap gap-2">
        <Dialog
          open={model.open}
          onOpenChange={model.onOpenChange}
          title={t('correct')}
          description={t('dialogBody')}
          closeLabel={t('close')}
          closeDisabled={model.pending}
          trigger={
            <Button>
              <PenLine aria-hidden="true" className="size-4" />
              {t('correct')}
            </Button>
          }
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              model.onCorrect();
            }}
          >
            <Field label={t('descriptionLabel')} help={t('descriptionHelp', { max: DESCRIPTION_MAX })}>
              {(control) => (
                <Textarea
                  {...control}
                  required
                  rows={5}
                  maxLength={DESCRIPTION_MAX}
                  value={model.description}
                  onChange={(event) => model.onDescription(event.target.value)}
                />
              )}
            </Field>
            <DialogFooter
              cancel={
                <Button type="button" onClick={() => model.onOpenChange(false)} disabled={model.pending}>
                  {t('cancel')}
                </Button>
              }
              main={
                <Button type="submit" variant="primary" aria-busy={model.pending || undefined}>
                  {t('send')}
                </Button>
              }
            >
              {answer}
            </DialogFooter>
          </form>
        </Dialog>
      </div>
      {!model.open && answer}
    </Card>
  );
}
