import { Matches, ValidationOptions } from 'class-validator'

const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Valida el formato canónico de un UUID sin exigir versión/variante RFC 4122.
 * Necesario para identificadores sembrados manualmente (p. ej. 00000000-0000-0000-0000-000000000001),
 * que `@IsUUID()` rechaza aunque sean válidos para PostgreSQL.
 */
export const IsUuidLike = (options?: ValidationOptions) =>
  Matches(UUID_FORMAT, { message: ({ property }) => `${property} must be a UUID`, ...options })
