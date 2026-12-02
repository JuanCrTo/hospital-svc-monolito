import { MigrationInterface, QueryRunner } from 'typeorm'

const PREVIOUS_TYPES = [
  'general',
  'appointment',
  'result',
  'billing',
  'payment',
  'authorization',
  'pqrs',
  'document',
  'referral',
  'procedure',
  'emergency',
  'follow_up'
]

const check = (types: string[]) => `CHECK ("type" IN (${types.map(type => `'${type}'`).join(',')}))`

/** Tipo de notificación `medication` para los avisos de las solicitudes de medicamentos del portal. */
export class MedicationNotificationType20261122150000 implements MigrationInterface {
  name = 'MedicationNotificationType20261122150000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "notifications" DROP CONSTRAINT "chk_notifications_type"')
    await queryRunner.query(`ALTER TABLE "notifications" ADD CONSTRAINT "chk_notifications_type" ${check([...PREVIOUS_TYPES, 'medication'])}`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "notifications" SET "type" = 'general' WHERE "type" = 'medication'`)
    await queryRunner.query('ALTER TABLE "notifications" DROP CONSTRAINT "chk_notifications_type"')
    await queryRunner.query(`ALTER TABLE "notifications" ADD CONSTRAINT "chk_notifications_type" ${check(PREVIOUS_TYPES)}`)
  }
}
