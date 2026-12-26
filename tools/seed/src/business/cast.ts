// The business examples' invented names (AIV-P2-225), all listed in docs/00-product/personas.md. Nobody here is real,
// every email is @example.com and nobody can sign in as them.

export const COMPANY_NAMES = [
  'Marmalade Moon Logistics',
  'Paper Kite Bakery',
  'Teapot Harbour Foods',
  'Velvet Cactus Studios',
  'Pebble Lantern Clinics',
  'Saffron Puffin Travel',
  'Cobweb Orchard Robotics',
  'Humming Anchor Freight',
  'Biscuit Comet Labs',
  'Origami Camel Interiors',
  'Pickled Star Media',
  'Sleepy Falcon Finance',
  'Copper Mango Builders',
  'Waffle Summit Energy',
  'Indigo Walrus Retail',
  'Clockwork Fig Software',
  'Bubble Dune Water',
  'Quilted Otter Homes',
  'Noodle Galaxy Kitchens',
  'Feather Forge Engineering',
  'Lemon Yeti Cooling',
  'Sandcastle Owl Insurance',
  'Jellybean Canyon Games',
  'Tumbleweed Piano Academy',
  'Mothball Meadow Textiles',
  'Glitter Tortoise Events',
  'Cardamom Rocket Delivery',
  'Snowglobe Date Farms',
  'Puddle Phoenix Cleaning',
  'Kettle Narwhal Marine',
  'Daisy Kraken Security',
  'Muffin Meteor Pharmacy',
  'Accordion Lynx Legal',
  'Pumpkin Glacier Cloud',
  'Turnip Sapphire Motors',
  'Windmill Gecko Consulting',
  'Acorn Lagoon Education',
  'Toffee Pelican Ports',
  'Lighthouse Hedgehog Care',
  'Confetti Ibex Surveys',
] as const;

/** The invented operator team: always paused, so none of them can do anything. */
export const TEAM = [
  { name: 'Bramble Sales', email: 'bramble.sales@example.com', role: 'sales' },
  { name: 'Clover Sales', email: 'clover.sales@example.com', role: 'sales' },
  { name: 'Juniper Marketing', email: 'juniper.marketing@example.com', role: 'marketing' },
  { name: 'Sorrel Support', email: 'sorrel.support@example.com', role: 'support' },
  { name: 'Teasel Support', email: 'teasel.support@example.com', role: 'support' },
  { name: 'Yarrow Support', email: 'yarrow.support@example.com', role: 'support' },
] as const;

const slug = (company: string) => company.toLowerCase().replaceAll(' ', '-');
/** A company's first admin, then its recruiters. */
export const companyEmail = (company: string, seat: number) => `${slug(company)}.${seat + 1}@example.com`;

export const REQUESTS = [
  { subject: 'broken', title: 'A page does not load', text: 'The list stays empty after we open it.' },
  { subject: 'question', title: 'How do we add a colleague', text: 'Where do we invite another recruiter?' },
  { subject: 'account', title: 'Change our billing period', text: 'Can we move to a different period?' },
  { subject: 'idea', title: 'An export we would use', text: 'A spreadsheet of the shortlist would help us.' },
] as const;
export const ANSWER = 'Thank you, we have looked into it. Tell us if it happens again.';
