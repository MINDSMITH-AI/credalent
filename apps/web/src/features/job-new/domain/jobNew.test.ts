import { describe, expect, it } from 'vitest';
import { factsToValues } from './jobFacts.ts';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import {
  byFamily,
  defaultJobType,
  detailsToValues,
  descriptionPlaceholder,
  guessJobType,
  jobTypeOptions,
  liveErrors,
  parseNewJobForm,
} from './jobNew.ts';

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const owner = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('parseNewJobForm', () => {
  it('accepts a one-line description and drops empty optional fields', () => {
    expect(
      parseNewJobForm(
        form({ jobType: 'ai_llm_engineering', title: ' Senior AI Engineer ', description: 'LLM work.', team: ' ' }),
        CATALOGUE_V1,
      ),
    ).toEqual({
      input: {
        jobType: 'ai_llm_engineering',
        title: 'Senior AI Engineer',
        description: 'LLM work.',
        team: null,
        clientId: null,
        location: null,
        hiringOwnerUserId: null,
        notes: null,
        workPattern: null,
        applicationsCloseOn: null,
        seniority: null,
      },
    });
  });

  it('AIV-P1-670: keeps the edited work mode and the notes, and refuses a work mode that is not one of three', () => {
    const parsed = parseNewJobForm(
      form({ jobType: 'sales', title: 'AE', workMode: 'remote', notes: ' Call with the Head of Product. ' }),
      CATALOGUE_V1,
    );
    expect(parsed).toMatchObject({ input: { workPattern: 'remote', notes: 'Call with the Head of Product.' } });
    expect(parseNewJobForm(form({ jobType: 'sales', title: 'AE', workMode: 'anywhere' }), CATALOGUE_V1)).toHaveProperty(
      'state',
    );
  });

  it('AIV-P1-670: the company is a client of the agency by its name, and never the team (AIV-P1-781)', () => {
    const read = {
      title: { value: 'Senior AI Engineer', quote: 'Senior AI Engineer' },
      company: { value: 'Meridian Digital', quote: 'Meridian Digital' },
      location: null,
      workMode: { value: 'on_site' as const, quote: 'on-site' },
      team: null,
      seniority: null,
      facts: {},
    };
    const clients = [{ value: 'c1', label: 'meridian digital' }];
    expect(detailsToValues(read, clients)).toEqual({
      title: 'Senior AI Engineer',
      workMode: 'on_site',
      clientId: 'c1',
    });
    expect(detailsToValues(read, [{ value: 'c2', label: 'Falcon Pay' }])).not.toHaveProperty('clientId');
    expect(detailsToValues(read, null)).toEqual({ title: 'Senior AI Engineer', workMode: 'on_site' });
  });

  it('AIV-P1-687: the department, seniority and other details fill their fields', () => {
    const values = detailsToValues(
      {
        title: null,
        company: null,
        location: null,
        workMode: null,
        team: { value: 'Data Platform', quote: 'Department: Data Platform.' },
        seniority: { value: { track: 'individual', level: 'senior' }, quote: 'Seniority: Senior.' },
        facts: { openings: 1, salary: { minMinor: 100, maxMinor: 200, currency: 'SAR', period: 'month' } },
      },
      [],
    );
    expect(values).toEqual({
      team: 'Data Platform',
      seniorityTrack: 'individual',
      seniorityLevel: 'senior',
      openings: '1',
      salaryMin: '1',
      salaryMax: '2',
      salaryCurrency: 'SAR',
      salaryPeriod: 'month',
    });
    expect(guessJobType('Senior Data Reliability Engineer', CATALOGUE_V1)).toBe('devops_sre');
  });

  it('keeps a hiring owner id', () => {
    const parsed = parseNewJobForm(
      form({ jobType: 'sales', title: 'Account Executive', hiringOwnerUserId: owner }),
      CATALOGUE_V1,
    );
    expect('input' in parsed && parsed.input.hiringOwnerUserId).toBe(owner);
  });

  it('asks for a title and a job type, keeping what was typed', () => {
    expect(parseNewJobForm(form({ title: '  ', description: 'Thin.' }), CATALOGUE_V1)).toEqual({
      state: {
        errors: { title: true, jobType: true },
        error: null,
        saved: false,
        values: {
          jobType: '',
          title: '  ',
          description: 'Thin.',
          team: '',
          clientId: '',
          location: '',
          hiringOwnerUserId: '',
          workMode: '',
          notes: '',
          applicationsCloseOn: '',
          seniorityTrack: '',
          seniorityLevel: '',
          ...factsToValues(null),
        },
      },
    });
  });

  it.each([
    { jobType: 'astrology', title: 'x' },
    { jobType: 'sales', title: 'x'.repeat(201) },
    { jobType: 'sales', title: 'x', hiringOwnerUserId: 'not-an-id' },
    { jobType: 'sales', title: 'x', clientId: "' or 1=1" },
  ])('refuses a forged or over-long %o', (fields) => {
    const parsed = parseNewJobForm(form(fields), CATALOGUE_V1);
    expect('state' in parsed && parsed.state.error).toBe(fields.jobType === 'astrology' ? null : 'failed');
  });

  it('AIV-P2-044: refuses a job type the published catalogue retired, as one it never had', () => {
    const retired = {
      ...CATALOGUE_V1,
      jobTypes: CATALOGUE_V1.jobTypes.map((t) => ({
        ...t,
        state: t.key === 'sales' ? ('archived' as const) : ('published' as const),
      })),
    };
    const parsed = parseNewJobForm(form({ jobType: 'sales', title: 'Account Executive' }), retired);
    expect('state' in parsed && parsed.state.errors).toEqual({ jobType: true });
  });
});

describe('descriptionPlaceholder', () => {
  it.each([
    ['software_engineering', 'System design in production'],
    ['ai_llm_engineering', 'LLM systems in production'],
    ['sales', 'Closing sales'],
    ['qa_test_automation', 'Test automation design'],
    ['product_design', 'Interaction design craft'],
    ['technical_writing_support', 'Clear task documentation'],
  ])('lists the %s starters, %s first', (jobType, first) => {
    const starters = jobTypeOptions(CATALOGUE_V1).find((o) => o.value === jobType)?.starters ?? [];
    const lines = descriptionPlaceholder('What this person must be able to do:', starters).split('\n');
    expect(lines[0]).toBe('What this person must be able to do:');
    expect(lines[1]).toBe(`- ${first}`);
    expect(lines).toHaveLength(5);
  });

  it('is the intro alone before a job type is chosen', () => {
    expect(descriptionPlaceholder('Intro', [])).toBe('Intro');
  });
});

describe('defaultJobType', () => {
  it('preselects a hiring focus that is a job type, and nothing for a catch-all', () => {
    expect(defaultJobType('data_ml', CATALOGUE_V1)).toBe('data_ml');
    expect(defaultJobType('several', CATALOGUE_V1)).toBe('');
    const retired = {
      ...CATALOGUE_V1,
      jobTypes: CATALOGUE_V1.jobTypes.map((t) => ({
        ...t,
        state: t.key === 'data_ml' ? ('archived' as const) : ('published' as const),
      })),
    };
    expect(defaultJobType('data_ml', retired)).toBe('');
  });
});

describe('guessJobType (AIV-P1-165): the job type is guessed from the title', () => {
  it.each([
    ['Senior AI Engineer', 'ai_llm_engineering'],
    ['Staff Backend Engineer', 'software_engineering'],
    ['QA Automation Engineer', 'qa_test_automation'],
    ['Data Scientist', 'data_ml'],
    ['Site Reliability Engineer', 'devops_sre'],
    ['Forward-Deployed Engineer', 'forward_deployed_engineering'],
    ['Product Manager', 'product_management'],
    ['Product Designer', 'product_design'],
    ['Real Estate Sales Consultant', 'sales'],
    ['Technical Writer', 'technical_writing_support'],
    // "ai" inside a word is not the job type, and a title with no known word guesses nothing.
    ['Maintenance Lead', null],
    ['', null],
  ])('%s -> %s', (title, expected) => {
    expect(guessJobType(title, CATALOGUE_V1)).toBe(expected);
  });

  it('never guesses a job type the catalogue has retired', () => {
    const retired = {
      ...CATALOGUE_V1,
      jobTypes: CATALOGUE_V1.jobTypes.map((t) =>
        t.key === 'ai_llm_engineering' ? { ...t, state: 'archived' as const } : t,
      ),
    };
    // The next match in order is offered instead.
    expect(guessJobType('Senior AI Engineer', retired)).toBe('software_engineering');
  });
});

const leader = (key: string) => ({
  key,
  label: { en: key },
  evidence: { en: 'References' },
  starterCompetencies: ['A', 'B', 'C', 'D'],
  codeAnchors: {},
  state: 'published' as const,
  family: null,
  defaults: [],
});

describe('guessJobType (AIV-P1-483): the leadership job types, once the catalogue offers them', () => {
  const catalogue = {
    ...CATALOGUE_V1,
    jobTypes: [
      ...CATALOGUE_V1.jobTypes,
      leader('engineering_management'),
      leader('product_owner'),
      leader('product_technology_leadership'),
    ],
  };
  it.each([
    ['Engineering Manager, Platform', 'engineering_management'],
    ['Product Owner, Payments', 'product_owner'],
    ['VP of Product', 'product_technology_leadership'],
    ['CTO', 'product_technology_leadership'],
    ['Product Manager', 'product_management'],
  ])('%s -> %s', (title, expected) => {
    expect(guessJobType(title, catalogue)).toBe(expected);
  });

  it('falls back to product management for a product owner where the catalogue does not offer product owner', () => {
    expect(guessJobType('Product Owner, Payments', CATALOGUE_V1)).toBe('product_management');
    expect(guessJobType('Engineering Manager, Platform', CATALOGUE_V1)).toBe('devops_sre');
  });
});

describe('liveErrors (AIV-P1-482): errors clear once the field is fixed', () => {
  it.each([
    [
      { title: true, jobType: true },
      { title: '', jobType: '' },
      { title: true, jobType: true },
    ],
    [{ title: true, jobType: true }, { title: 'Head of Sales', jobType: '' }, { jobType: true }],
    [{ title: true, jobType: true }, { title: 'Head of Sales', jobType: 'sales' }, {}],
    // Not shown before a submit asked for it.
    [{}, { title: '', jobType: '' }, {}],
  ] as const)('%j with %j -> %j', (errors, fields, expected) => {
    expect(liveErrors(errors, { ...fields, seniorityTrack: '', seniorityLevel: '' })).toEqual(expected);
  });

  it('keeps the seniority error until a level of the chosen track is picked (AIV-P1-556)', () => {
    const fields = { title: 'T', jobType: 'sales', seniorityTrack: 'management', seniorityLevel: '' };
    expect(liveErrors({ seniority: true }, fields)).toEqual({ seniority: true });
    expect(liveErrors({ seniority: true }, { ...fields, seniorityLevel: 'manager' })).toEqual({});
    expect(liveErrors({ seniority: true }, { ...fields, seniorityTrack: '' })).toEqual({});
  });
});

const parsedJob = (fields: Record<string, string>) =>
  parseNewJobForm(
    form({ jobType: 'ai_llm_engineering', title: 'AI Engineer', description: '', ...fields }),
    CATALOGUE_V1,
  );

describe('seniority on Add a job (AIV-P1-556)', () => {
  it('reads no track as not set, and a track with one of its levels as the seniority', () => {
    expect(parsedJob({ seniorityTrack: '', seniorityLevel: 'senior' })).toMatchObject({ input: { seniority: null } });
    expect(parsedJob({ seniorityTrack: 'individual', seniorityLevel: 'senior' })).toMatchObject({
      input: { seniority: { track: 'individual', level: 'senior' } },
    });
  });

  it.each([
    ['individual', ''],
    ['individual', 'manager'],
    ['management', 'staff'],
  ])('refuses %s with level %j', (seniorityTrack, seniorityLevel) => {
    expect(parsedJob({ seniorityTrack, seniorityLevel })).toMatchObject({ state: { errors: { seniority: true } } });
  });

  it('groups the roles by family, in catalogue order', () => {
    const { groups, unplaced } = byFamily(jobTypeOptions(CATALOGUE_V1));
    expect(groups.map((g) => g.family)).toEqual([
      'Software engineering',
      'AI and LLM engineering',
      'Data and machine learning',
      'Product',
      'Sales',
      'Technical writing and support',
    ]);
    expect(groups[1]?.roles.map((r) => r.label)).toEqual(['AI and LLM engineering']);
    expect(unplaced).toEqual([]);
  });
});

describe('guessJobType (AIV-P1-720): the base catalogue job types, once the catalogue offers them', () => {
  const [first] = CATALOGUE_V1.jobTypes;
  if (!first) throw new Error('catalogue version 1 has no job type');
  const catalogue = {
    ...CATALOGUE_V1,
    jobTypes: [
      ...CATALOGUE_V1.jobTypes,
      ...[
        'security_engineering',
        'ai_architecture',
        'ai_product_management',
        'ai_agent_engineering',
        'ml_engineering_mlops',
        'solution_architecture',
        'data_engineering',
        'data_analytics',
        'ux_research',
        'technical_program_management',
        'project_delivery_management',
        'business_analysis',
        'solutions_engineering',
        'customer_success',
        'customer_support',
        'product_marketing',
        'growth_marketing',
        'talent_acquisition',
        'financial_planning_analysis',
        'mobile_engineering',
        'cloud_platform_engineering',
        'backend_engineering',
        'frontend_engineering',
        'full_stack_engineering',
      ].map((key) => ({ ...first, key })),
    ],
  };

  it.each([
    ['Senior Application Security Engineer', 'security_engineering'],
    ['AI Solutions Architect', 'ai_architecture'],
    ['Group Product Manager, AI Product', 'ai_product_management'],
    ['Agentic Systems Engineer', 'ai_agent_engineering'],
    ['MLOps Engineer', 'ml_engineering_mlops'],
    ['Principal Solution Architect', 'solution_architecture'],
    ['Senior Data Engineer', 'data_engineering'],
    ['Data Analyst, Growth', 'data_analytics'],
    ['UX Researcher', 'ux_research'],
    ['Technical Program Manager', 'technical_program_management'],
    ['Delivery Manager', 'project_delivery_management'],
    ['Business Analyst', 'business_analysis'],
    ['Solutions Engineer', 'solutions_engineering'],
    ['Customer Success Manager', 'customer_success'],
    ['Technical Support Engineer', 'customer_support'],
    ['Product Marketing Manager', 'product_marketing'],
    ['Growth Marketer', 'growth_marketing'],
    ['Talent Acquisition Partner', 'talent_acquisition'],
    ['FP&A Analyst', 'financial_planning_analysis'],
    ['iOS Developer', 'mobile_engineering'],
    ['Platform Engineer', 'cloud_platform_engineering'],
    ['Staff Backend Engineer', 'backend_engineering'],
    ['Front-end Developer', 'frontend_engineering'],
    ['Full-stack Engineer', 'full_stack_engineering'],
    // The narrower types still win, and the wider ones keep what is theirs.
    ['Engineering Manager, Platform', 'devops_sre'],
    ['Senior AI Engineer', 'ai_llm_engineering'],
    ['Forward-deployed Engineer', 'forward_deployed_engineering'],
    ['Senior Data Reliability Engineer', 'devops_sre'],
    ['Product Designer', 'product_design'],
    ['Technical Writer', 'technical_writing_support'],
    ['Data Scientist', 'data_ml'],
    // A word of a base job type inside another role's title does not take it.
    ['Product Manager, Growth', 'product_management'],
    ['Product Designer, Growth', 'product_design'],
    ['Data Scientist, Growth', 'data_ml'],
    ['Growth Engineer', 'software_engineering'],
    ['Sales Growth Manager', 'sales'],
    ['Product Manager, Mobile', 'product_management'],
    ['Mobile Product Designer', 'product_design'],
    ['Mobile Sales Executive', 'sales'],
    ['iOS QA Engineer', 'qa_test_automation'],
    ['Backend QA Automation Engineer', 'qa_test_automation'],
    ['Test Architect', 'qa_test_automation'],
    ['Product Manager, Customer Support', 'product_management'],
    ['Sales Manager, Security', 'sales'],
    ['Data Architect', 'data_ml'],
    ['Penetration Tester', 'security_engineering'],
    ['Customer Support Agent', 'customer_support'],
    ['Product Manager, AI', 'ai_product_management'],
    ['AI Product Manager', 'ai_product_management'],
    ['AI Product Designer', 'ai_llm_engineering'],
    ['Sales Executive, Cyber Security', 'sales'],
    ['Product Manager, SEO', 'product_management'],
    ['Product Manager, Business Intelligence', 'product_management'],
    ['Product Designer, Help Desk', 'product_design'],
    ['Customer Support Manager', 'customer_support'],
    ['Head of Customer Support', 'customer_support'],
    ['Cyber Security Analyst', 'security_engineering'],
    ['SEO Specialist', 'growth_marketing'],
    ['Business Intelligence Analyst', 'data_analytics'],
    ['Security Guard', null],
    ['Landscape Architect', null],
  ])('%s is %s', (title, expected) => {
    expect(guessJobType(title, catalogue)).toBe(expected);
  });

  it('falls through to the wider type where the catalogue does not offer the narrower one', () => {
    expect(guessJobType('Solutions Engineer', CATALOGUE_V1)).toBe('forward_deployed_engineering');
    expect(guessJobType('Senior Data Engineer', CATALOGUE_V1)).toBe('data_ml');
  });
});

describe('AIV-P1-E23: days in the office state hybrid', () => {
  it.each([
    [3, undefined, 'hybrid'],
    [5, undefined, undefined],
    [3, 'on_site', 'on_site'],
  ] as const)('%s days, stated %s: %s', (days, stated, expected) => {
    const details = {
      facts: { officeDaysPerWeek: days },
      ...(stated && { workMode: { value: stated } }),
    } as unknown as Parameters<typeof detailsToValues>[0];
    expect(detailsToValues(details, null).workMode).toBe(expected);
  });
});
