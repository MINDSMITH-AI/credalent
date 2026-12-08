'use client';

// AIV-P2-090: the page behind "Ask us to delete your data" in a candidate's email. No artboard draws it; it follows the
// upload portal's public page (Portal.dc.html): the Credalent mark, one heading, one paragraph and one primary button.
// AIV-P1-408: opening it emails a code to the address on file; the code field and button record the request once.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, Label, SuccessBanner } from '@credalent/ui';
import Image from 'next/image';
import type { ReactNode } from 'react';
import type { DeleteDataModel } from '../domain/deleteData.ts';

function Frame({ children }: { children: ReactNode }) {
  const t = useTranslations();
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-[760px] items-center gap-2.5 px-[clamp(16px,4vw,32px)] py-3.5 font-display text-[18px] font-bold">
          <Image
            src="/brand/credalent-mark.png"
            alt=""
            width={34}
            height={34}
            className="rounded-[9px] ring-1 ring-border-strong"
          />
          {t('shell.wordmark')}
        </div>
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-[clamp(16px,4vw,32px)] py-10"
      >
        {children}
      </main>
    </div>
  );
}

const heading = 'font-display text-[clamp(28px,4vw,36px)] leading-[1.15] font-bold tracking-[-0.02em] text-balance';

/** A link that is malformed or changed: nothing is recorded, and nothing says whose it was. */
export function DeleteLinkInvalid() {
  const t = useTranslations('deleteData');
  return (
    <Frame>
      <h1 className={heading}>{t('title')}</h1>
      <p role="alert" className="max-w-[62ch] text-[16px] leading-6 text-text-2">
        {t('invalid')}
      </p>
    </Frame>
  );
}

export function DeleteDataPage({ model }: { model: DeleteDataModel }) {
  const t = useTranslations('deleteData');
  const done = model.result === 'recorded' || model.result === 'already' || model.opened === 'already';
  const alert = model.result && !done ? model.result : model.opened === 'sent' ? null : model.opened;
  // A locked, expired or no longer valid code cannot be retried here: opening the link again sends a new one.
  const canEnter =
    !done && model.opened === 'sent' && !['locked', 'codeExpired', 'invalid'].includes(model.result ?? '');
  return (
    <Frame>
      <h1 className={heading}>{t('title')}</h1>
      <p className="max-w-[62ch] text-[16px] leading-6 text-text-2">{t('body')}</p>
      <SuccessBanner>{done && t(model.result === 'recorded' ? 'recorded' : 'already')}</SuccessBanner>
      {alert && !done && (
        <p role="alert" className="max-w-[62ch] text-meta font-semibold text-err-text">
          {t(alert)}
        </p>
      )}
      {canEnter && (
        <form
          className="flex max-w-[62ch] flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            model.onSubmit();
          }}
        >
          <p className="text-[16px] leading-6 font-semibold">{t('codeSent')}</p>
          <p className="text-meta text-text-2">{t('codeHint')}</p>
          <Label htmlFor="delete-code">{t('codeLabel')}</Label>
          <Input
            id="delete-code"
            className="max-w-[12rem]"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            value={model.code}
            aria-invalid={model.result === 'wrong' || undefined}
            onChange={(event) => model.onCode(event.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            size="large"
            className="self-start"
            aria-busy={model.pending || undefined}
          >
            {model.pending ? t('asking') : t('ask')}
          </Button>
        </form>
      )}
    </Frame>
  );
}
