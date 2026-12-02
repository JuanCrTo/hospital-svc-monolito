export const isPgCode = (error: unknown, code: string): boolean => {
  const driver = (error as { driverError?: unknown })?.driverError ?? error
  return typeof driver === 'object' && driver !== null && 'code' in driver && (driver as { code?: string }).code === code
}

export const clean = (value: string | undefined | null): string | null => (value === undefined || value === null ? null : value.trim() || null)
