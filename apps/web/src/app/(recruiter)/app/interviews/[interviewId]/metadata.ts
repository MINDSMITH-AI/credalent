import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { seesInterviewOnce } from './seesInterviewOnce.ts';

/**
 * The title names the page, never the person: it reaches the browser's history (AGENTS.md 1.2). An interview the member
 * may not see is decided here too: the browser keeps this title over the not-found page's own otherwise.
 */
export const interviewMetadata =
  (title: 'scorecard.pageTitle' | 'scorecard.live.pageTitle') =>
  async ({ params }: { params: Promise<{ interviewId: string }> }): Promise<Metadata> => {
    if ((await seesInterviewOnce((await params).interviewId)) === false) notFound();
    return { title: (await getTranslations(defaultLocale, defaultTimeZone))(title) };
  };
