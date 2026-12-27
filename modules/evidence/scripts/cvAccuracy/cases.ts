// The synthetic CVs the reader is measured on (AIV-P1-756): the same 100 every time, with the answer known because the
// CV is made from it. People are the synthetic cast (docs/00-product/personas.md); employers are described.
export type Kind = keyof typeof HOW_MANY;
type Role = { title: string; dates: string; lines: string[] };
export type Case = { id: string; kind: Kind; name: string; roles: Role[]; skills: string[]; arabic: boolean };

/** How many of each kind: mostly the ordinary ones, enough of the hard ones to see a pattern. */
export const HOW_MANY = {
  plain: 20,
  linked: 8,
  photo: 10,
  sidebar: 12,
  band: 10,
  'two-page': 8,
  word: 10,
  arabic: 10,
  scan: 6,
  'arabic-scan': 2,
  'phone-photo': 4,
};

const PEOPLE = [
  'Sara Al Qahtani',
  'Arjun Menon',
  'Huda Al Mansoori',
  'Daniel Novak',
  'Priya Nair',
  'Omar Al Suwaidi',
  'Maria Santos',
  'Rana Malik',
  'Hessa Al Mazrouei',
  'Karim Nasser',
  'Anjali Iyer',
  'Tarek Mansour',
  'Sneha Iyer',
];
const ARABIC_PEOPLE = ['سارة القحطاني', 'هدى المنصوري', 'كريم ناصر'];
const TITLES = [
  'AI Engineer',
  'Backend Engineer',
  'QA Automation Engineer',
  'Data Analyst',
  'Product Manager',
  'Payroll Officer',
  'Site Engineer',
  'Staff Nurse',
  'Sales Consultant',
  'Procurement Specialist',
  'Accountant',
];
const ARABIC_TITLES = ['مهندسة ذكاء اصطناعي', 'محللة بيانات', 'محاسبة', 'مهندسة موقع', 'مديرة منتجات'];
const LINES = [
  'Led the move of the payments regression suite to a nightly run on every service',
  'Cut the time a release waits for its checks from two days to three hours',
  'Built an evaluation set of 200 refund questions and the gate that uses it',
  'Trained nine new joiners and wrote the handbook the team still follows',
  'Reconciled the monthly accounts of four branches with no open items at year end',
  'Agreed new terms with twelve suppliers and lowered the cost of each order by 8%',
  'Ran the weekly review with the client and closed every action within the month',
  'Wrote the test data builder that five product teams now share for their releases',
];
const ARABIC_LINES = [
  'قيادة فريق من خمسة أشخاص في بناء مساعد يجيب عن أسئلة التجار',
  'إعداد التقارير الشهرية لأربعة فروع دون بنود مفتوحة في نهاية العام',
  'تدريب تسعة موظفين جدد وكتابة دليل العمل الذي يتبعه الفريق',
  'خفض مدة انتظار الإصدار من يومين إلى ثلاث ساعات',
];
const SKILLS = [
  'Python',
  'TypeScript',
  'PostgreSQL',
  'Azure OpenAI',
  'Playwright',
  'Power BI',
  'SAP',
  'AutoCAD',
  'Excel',
  'Kubernetes',
  'Terraform',
  'Salesforce',
  'Jira',
  'LangGraph',
  'Tableau',
  'Node.js',
  'C#',
  'CI/CD',
];

/** `count` different entries of `list`, chosen by `n` alone. */
const pick = <T>(list: readonly T[], n: number, count: number) =>
  Array.from({ length: count }, (_, i) => list[(n * 3 + i) % list.length] as T);

const MONTHS = ['Jan', 'Mar', 'Jun', 'Sep', 'Nov'];
const ARABIC_MONTHS = ['يناير', 'مارس', 'يونيو', 'سبتمبر', 'نوفمبر'];

function caseOf(kind: Kind, n: number, i: number): Case {
  const arabic = kind.startsWith('arabic');
  const months = arabic ? ARABIC_MONTHS : MONTHS;
  const people = arabic ? ARABIC_PEOPLE : PEOPLE;
  const month = (at: number) => months[at % months.length];
  const count = kind === 'two-page' ? 11 : 2 + (n % 2);
  // No year repeats within a CV, so every role's dates are its own.
  const roles = pick(arabic ? ARABIC_TITLES : TITLES, n, count).map((title, r) => {
    const from = 2025 - r * 2 - (n % 2);
    const until = r === 0 ? (arabic ? 'الآن' : 'Present') : `${month(n + r + 2)} ${from + 1}`;
    return {
      title,
      dates: `${month(n + r)} ${from} - ${until}`,
      lines: pick(arabic ? ARABIC_LINES : LINES, n + r, kind === 'two-page' ? 6 : 3),
    };
  });
  return {
    id: `${kind}-${String(i + 1).padStart(2, '0')}`,
    kind,
    name: people[n % people.length] ?? '',
    roles,
    skills: pick(SKILLS, n, 5 + (n % 4)),
    arabic,
  };
}

export const CASES: Case[] = Object.entries(HOW_MANY)
  .flatMap(([kind, many]) => Array.from({ length: many }, (_, i) => [kind as Kind, i] as const))
  .map(([kind, i], n) => caseOf(kind, n, i));
