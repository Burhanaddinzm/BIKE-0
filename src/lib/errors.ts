export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const notFound = (what: string, id?: string) => new AppError(404, 'NOT_FOUND', `${what}${id ? ` ${id}` : ''} not found`);
export const badRequest = (message: string, details?: unknown) => new AppError(400, 'BAD_REQUEST', message, details);
export const conflict = (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details);
export const gate = (message: string, blockers: string[]) => new AppError(422, 'ZERO_FAULT_GATE', message, { blockers });
