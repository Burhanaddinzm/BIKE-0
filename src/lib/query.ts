import { z } from 'zod';

/** Query-string boolean: "false"/"0"/"no" are false. (z.coerce.boolean() treats any non-empty string as true.) */
export const qbool = (dflt: boolean) =>
  z.union([z.boolean(), z.string()]).optional().transform((v) => (v === undefined ? dflt : typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));
