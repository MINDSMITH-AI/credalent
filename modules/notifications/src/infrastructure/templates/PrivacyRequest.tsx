import type { PrivacyCheckData, PrivacyDoneData } from '../../domain/email.ts';
import { Button, CopyLink, EmailLayout, Heading, Text, type LayoutCopy } from './components.tsx';
import type { TemplateContext } from './render.ts';

// The two emails of an export or correct request (AIV-P5-061), HTML and plain text: "Confirm it is you" with the
// single-use link, and "Your correction is done". No artboard draws them; they follow the other Credalent-own emails.
// Deviations: a fixed subject and one button, no name, workspace or job, never what the candidate wrote, and no "delete
// my data" link, because neither is from one workspace.

const privacyEmail =
  (key: 'privacyCheck' | 'privacyDone') =>
  (data: PrivacyCheckData | PrivacyDoneData, { t, layout }: TemplateContext) => {
    const { dir } = layout;
    const k = `emails.${key}` as const;
    const copy: LayoutCopy = {
      ...layout,
      title: t(`${k}.subject`),
      preheader: t(`${k}.preheader`),
      sentBy: t(`${k}.sentBy`),
    };
    const heading = t(`${k}.heading`);
    const body = t(`${k}.body`);
    const button = t(`${k}.button`);

    const element = (
      <EmailLayout copy={copy}>
        <Heading dir={dir}>{heading}</Heading>
        <Text dir={dir}>{body}</Text>
        <Button dir={dir} accent={layout.accent} brandColor={layout.brandColor} href={data.link}>
          {button}
        </Button>
        <CopyLink dir={dir} label={layout.copyLinkLabel} href={data.link} />
      </EmailLayout>
    );

    const text = [
      ...(layout.devBand ? [layout.devBand, ''] : []),
      copy.sentBy,
      '',
      heading.toUpperCase(),
      '',
      body,
      '',
      `${button}:`,
      data.link,
    ];
    return { subject: copy.title, element, text };
  };

export const privacyCheck = privacyEmail('privacyCheck');
export const privacyDone = privacyEmail('privacyDone');
