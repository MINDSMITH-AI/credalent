import { pgSchema, text } from 'drizzle-orm/pg-core';

export const plans = pgSchema('billing').table('subscription', { plan: text('plan') });
