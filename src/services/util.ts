export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
export const nowIso = (): string => new Date().toISOString();
