// UAE public holidays, which `suggestTimes` never offers (AIV-P1-788); a person may still pick one by hand.
// Official source: Cabinet Resolution No. 27 of 2024 (https://u.ae/en/information-and-services/public-holidays-and-religious-affairs/public-holidays)
// and each holiday's announcement by the Ministry of Human Resources and Emiratisation. Update it once a year, when the
// next year's dates are published, and correct a provisional date once the moon sighting is announced.
// Provisional dates: the calculated ones Khaleej Times published for 2027, read on 31 Dec 2026.
// shortcut: covers 2027 only, so nothing is skipped after 3 Dec 2027; add 2028 before interviews are booked in it.
const UAE_HOLIDAYS: Readonly<Record<string, 'fixed' | 'provisional'>> = {
  '2027-01-01': 'fixed', // New Year's Day
  '2027-03-09': 'provisional', // Eid Al Fitr
  '2027-03-10': 'provisional',
  '2027-03-11': 'provisional',
  '2027-03-12': 'provisional', // a holiday only if Ramadan has 30 days
  '2027-05-15': 'provisional', // Arafah Day
  '2027-05-16': 'provisional', // Eid Al Adha
  '2027-05-17': 'provisional',
  '2027-05-18': 'provisional',
  '2027-06-06': 'provisional', // Hijri New Year
  '2027-08-14': 'provisional', // the Prophet's birthday
  '2027-12-02': 'fixed', // Eid Al Etihad (National Day)
  '2027-12-03': 'fixed',
};

/** A `YYYY-MM-DD` day in the workspace's zone: a workspace has no country, so its zone says whether it is in the UAE. */
export const isPublicHoliday = (day: string, timeZone: string) =>
  timeZone === 'Asia/Dubai' && Object.hasOwn(UAE_HOLIDAYS, day);
