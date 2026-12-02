import { ForbiddenException } from '@nestjs/common'

/**
 * Separación de funciones en tiempo de ejecución (por registro): la misma persona no puede
 * ejecutar dos pasos de control sobre el mismo objeto (p. ej. prescribir y dispensar).
 * No hay excepción para `tenant_admin`: su exención aplica solo a la asignación de roles.
 */
export function assertDifferentActor(previousActorId: string | null | undefined, currentActorId: string, reason: string): void {
  if (previousActorId && previousActorId === currentActorId) {
    throw new ForbiddenException(`Separation of duties: ${reason}`)
  }
}
