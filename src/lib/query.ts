import { z } from 'zod';

/** Query-string boolean: "false"/"0"/"no" are false. (z.coerce.boolean() treats any non-empty string as true.) */
export const qbool = (dflt: boolean) =>
  z.union([z.boolean(), z.string()]).optional().transform((v) => (v === undefined ? dflt : typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

/** Search words in any order: "11-32 HG31" finds "CS-HG31 8-speed 11-32". Each word must appear; % and _ are literal. */
export const searchWords = (s?: string) => {
  const words = (s ?? '').trim().split(/\s+/).filter(Boolean).map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  return words.length ? words : null;
};
