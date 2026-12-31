import { describe, expect, it } from 'vitest';
import { askedOfPerson } from './languages.ts';

// AIV-P1-781 (F73). Synthetic text only.
describe('Scenario: A language the product uses is not asked of the person', () => {
  // SAFETY: mutation check: askedOfPerson returning every language -> this test failed
  it.each([
    'Our models answer merchants in Arabic. You need clear written English.',
    'You will build models that answer merchants in Arabic, and you write clear English.',
    'The chatbot must reply in Arabic and the person needs clear written English.',
    'You will improve our Arabic NLP. Clear written English.',
  ])('keeps English and drops Arabic: %s', (description) => {
    expect(askedOfPerson(['Arabic', 'English (written)'], description)).toEqual(['English (written)']);
  });

  it('drops each language of a list the product answers in', () => {
    expect(askedOfPerson(['Arabic', 'English', 'Urdu'], 'The app supports users in Arabic, English and Urdu.')).toEqual(
      [],
    );
  });

  it.each([
    'You will answer merchants in Arabic and English.',
    'Our team and platform work in English. Our staff and the app support users in Arabic.',
    'Our models answer merchants in Arabic. You speak Arabic and English.',
    'Our models answer merchants in Arabic, Arabic is required, English too.',
    'Fluent Arabic and English required.',
    'The assistant must speak Arabic and English.',
    'Languages: Arabic, English',
    'You will write Arabic content for our app, and English content.',
    // Not named by its English name: nothing to judge by.
    'مطلوب التحدث',
  ])('keeps what the person needs or what is not clear: %s', (description) => {
    expect(askedOfPerson(['Arabic', 'English'], description)).toEqual(['Arabic', 'English']);
  });
});
