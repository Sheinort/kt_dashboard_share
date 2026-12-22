import { z } from 'zod';

export const settingsFileSchema = z.strictObject({ path: z.string().min(1), contents: z.string() });
export const themeFilesSchema = z.array(z.strictObject({ id: z.string().min(1), contents: z.string() }));
