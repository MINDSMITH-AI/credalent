import { getTranslations, type Locale } from '@credalent/i18n';
import type { NeedsYouData } from '../../domain/email.ts';
import { plainLetter } from './plainLetter.ts';

// "Something needs you" (AIV-P2-183). Plain HTML, not JSX: the worker queues it from its sweep and runs no JSX. No
// artboard draws it: it follows ELayout (Credalent's card, one button, the reason and privacy link), from Credalent.
// Which kinds of thing only; nothing to highlight, as nothing is cited (DESIGN.md).

export async function renderNeedsYou(
  { what, link, messages = [], button: own }: NeedsYouData,
  { locale, origin, synthetic, workspace }: { locale: Locale; origin: string; synthetic: boolean; workspace: string },
) {
  const t = await getTranslations(locale, 'UTC');
  const k = 'emails.needsYou';
  // A support reply says only that support replied.
  const support = what.every((subject) => subject === 'support_reply');
  // One operator message alone is headed by its own title.
  const [only] = what.every((item) => item === 'operator_message') && messages.length === 1 ? messages : [];
  const subject = only ? only.title : support ? t(`${k}.supportSubject`) : t(`${k}.subject`);
  const items = support
    ? []
    : what.filter((item) => item !== 'operator_message' || !messages.length).map((item) => t(`${k}.item.${item}`));
  const said = only ? [only.body] : messages.map((m) => `${m.title}: ${m.body}`);
  return plainLetter(t, {
    locale,
    origin,
    synthetic,
    subject,
    said,
    items,
    button: own ?? t(`${k}.button`),
    link,
    reason: t(`${k}.reason`, { workspace }),
  });
}
