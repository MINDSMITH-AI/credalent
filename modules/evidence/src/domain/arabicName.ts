// A CV's own name in Arabic (AIV-P1-755). Arabic has no capitals to tell a name from a heading, a greeting or a
// sentence, and a wrong name hides the wrong words and sends the real one to the model. So a line is a name only when
// it is labelled as one or starts with a given name people are known to have; anything else is no name, and the parse
// fails closed.
// shortcut: a given name not listed here is read only from its label, a line that starts with a listed name used as a
// word ("سعيد بالانضمام") is taken, and a surname that is also a title ("المهندس") is cut with its line refused; add
// names from pilot CVs, or correct the name on the profile.
const GIVEN_NAMES =
  'آدم آمنة أحمد أحلام أدهم أروى أسامة أسعد أسماء أسيل أشرف أكرم ألاء أماني أمجد أمل أميرة أمين أمينة أنس أنور أيمن ' +
  'أيوب إبراهيم إحسان إدريس إسحاق إسراء إسلام إسماعيل إلهام إلياس إيمان إيناس إيهاب ابتسام بدر براء بسام بسمة بشار ' +
  'بشرى بلال بهاء تالا تامر تركي تغريد توفيق ثامر جابر جاسم جعفر جلال جمال جمانة جميل جميلة جنى جهاد جواد جواهر جورج ' +
  'حاتم حازم حامد حسام حسن حسناء حسين حصة حليمة حمد حمدان حمزة حمود حنان حنين حياة حيدر خالد خالدة خديجة خلف خلود ' +
  'خليفة خليل خولة داليا دانة دانيال داود دعاء ديما دينا راشد رامي رانيا راوية ربى رجاء رحاب رزان رشا رشيد رضا رغد ' +
  'رقية رنا رنيم رهف روان روضة ريان رياض ريم ريما زايد زكريا زياد زيد زين زينب زينة سارة سالم سامر سامي سامية سحر ' +
  'سعاد سعد سعود سعيد سلطان سلمان سلمى سليمان سليم سماح سمر سمير سميرة سناء سهى سهيل سهير سيف شادي شذى شريف شعيب شما ' +
  'شمسة شهد شيخة شيماء صابر صالح صباح صفاء صفية صقر صلاح ضياء طارق طاهر طلال طه عائشة عادل عاصم عامر عباس عثمان عدنان ' +
  'عزيز عصام عفراء علاء علي علياء عماد عمار عمر عمرو عهود عيسى غادة غازي غسان فاتن فارس فاروق فاطمة فايز فداء فراس ' +
  'فرح فريد فهد فواز فؤاد فيصل قاسم قيس كاظم كريم كريمة كمال لارا لانا لبنى لجين لطيفة لمى لميس لؤي ليان ليث ليلى لين ' +
  'لينا ماجد ماجدة مارية ماريا مازن مالك ماهر مايا مبارك مجدي محسن محمد محمود مختار مراد مروان مروة مريم مزنة مشاري ' +
  'مصطفى مصعب معاذ معتز معن ملاك منار منال منذر منصور منى منيرة مها مهدي مهند موزة موسى مي ميثاء ميرا ميساء ناجي نادر ' +
  'نادية ناصر نايف نبيل نجلاء نجوى ندى نزار نسرين نهى نهيان نواف نوال نور نورا نورة نوف هادي هاشم هالة هاني هبة هدى ' +
  'هشام هلا هلال هند هيا هيثم هيفاء وائل وجدان وفاء وليد وليم ياسر ياسمين ياسين يحيى يزن يزيد يعقوب يوسف يونس ' +
  'أرجون أنيل أنيتا بريا راجيش سنيل سوريش عمران فايزة إمران كومار مارك ماري';
/** Titles, places and headings that end a name on its own line: "سارة القحطاني مهندسة برمجيات". */
const AFTER_WORDS =
  'مهندس مهندسة مطور مطورة مبرمج مبرمجة مدير مديرة محلل محللة مصمم مصممة مستشار مستشارة أخصائي أخصائية محاسب محاسبة ' +
  'منسق منسقة مسؤول مسؤولة مشرف مشرفة باحث باحثة رئيس رئيسة قائد خبير خبيرة معلم معلمة طبيب طبيبة ممرض ممرضة فني فنية ' +
  'موظف موظفة سيرة ذاتية معلومات بيانات ملخص خبرة هاتف جوال بريد عنوان جنسية تاريخ دبي أبوظبي';

/** Words no name holds: "حسن التعامل مع العملاء" starts with a given name and is a phrase. */
const NEVER_IN_A_NAME = 'مع في من إلى أن عن جدا تعامل عملاء سيرة سلوك تواصل عمل شركة لغة';

/** One spelling for a word: no vowel marks or stretching, and one form of each letter people write in two ways. */
const fold = (word: string) =>
  word
    .replace(/[\p{M}\u0640]/gu, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/[ئى]/g, 'ي')
    .replace(/ة$/, 'ه');
const setOf = (words: string) => new Set(words.split(' ').map(fold));
const given = setOf(GIVEN_NAMES);
const after = setOf(AFTER_WORDS);
const never = setOf(NEVER_IN_A_NAME);
const isGiven = (word: string) => given.has(fold(word)) || fold(word).startsWith('عبد');

const LABEL =
  /^(?:(?:full )?name|(?:ال)?[اأإ]سم(?:\s+(?:الكامل|الثلاثي|الرباعي|المتقدمة?|المرشحة?))?)\s*(?:[:：]|\s[–—-]\s)\s*/iu;
/** "د. ", "م/ ", "أ.د. ", "المهندسة ", "السيد ", and "اسمي" (my name is). */
const BEFORE_NAME = /^(?:(?:[ادمأ]\s?[./]\s?)+|(?:اسمي|ال(?:مهندس|سيد|[أا]ستاذ|دكتور)[ةه]?|دكتور[ةه]?)\s+)+/u;
const FIELDS = /\s+[–—|·•-]\s+|[,،|\t:：()[\]]|\s{2,}/u;
const WORD = /^\p{Script=Arabic}[\p{Script=Arabic}\p{M}'’-]*$/u;

/** The names in Arabic that one line of a CV's header holds, in order. */
export function arabicNamesIn(line: string): string[] {
  // Direction marks and presentation forms are how a PDF may write the same letters.
  const clean = line
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .trim();
  const value = clean.replace(LABEL, '');
  return value.split(FIELDS).flatMap((field, i) => {
    const words = field.trim().replace(BEFORE_NAME, '').replace(/\.$/, '').split(/\s+/);
    const end = words.findIndex((word) => !WORD.test(word) || after.has(fold(word)));
    const name = end < 0 ? words : words.slice(0, end);
    const known = (i === 0 && value !== clean) || isGiven(name[0] ?? '');
    const isName =
      known &&
      name.length >= 2 &&
      name.length <= 5 &&
      name.every((word) => !never.has(fold(word).replace(/^ال(?=..)/, '')));
    return isName ? [name.join(' ')] : [];
  });
}

/** True when the line is read in Arabic: it starts in it, or holds the value of a name label. */
export const readsInArabic = (line: string) =>
  /^\P{L}*\p{Script=Arabic}/u.test(line.normalize('NFKC').replace(LABEL, ''));
