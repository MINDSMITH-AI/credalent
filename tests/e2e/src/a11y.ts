import { defaultTimeZone, getTranslations } from '@credalent/i18n';

// AIV-P1-165 §17: names come from en.json through the app's
// own translator, so a copy change there does not break these specs.
export const t = await getTranslations('en', defaultTimeZone);
