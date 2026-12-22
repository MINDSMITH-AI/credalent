import { z } from 'zod';

/** Must match the check `api_key_name_check` (infrastructure/schema.ts). */
export const API_KEY_NAME_MAX = 80;
export const apiKeyNameSchema = z.string().trim().min(1).max(API_KEY_NAME_MAX);
