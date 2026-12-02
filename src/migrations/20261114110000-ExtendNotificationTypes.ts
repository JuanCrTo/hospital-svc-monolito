import { MigrationInterface, QueryRunner } from 'typeorm'

const BASE_TYPES = ['general', 'appointment', 'result', 'billing', 'payment', 'authorization', 'pqrs', 'document']
const CLINICAL_TYPES = ['referral', 'procedure', 'emergency', 'follow_up']

const check = (types: string[]) => `CHECK ("type" IN (${types.map(type => `'${type}'`).join(',')}))`

/** Tipos de notificación de los módulos asistenciales (remisiones, procedimientos, urgencias, seguimiento). */
export class ExtendNotificationTypes20261114110000 implements MigrationInterface {
  name = 'ExtendNotificationTypes20261114110000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "notifications" DROP CONSTRAINT "chk_notifications_type"')
    await queryRunner.query(`ALTER TABLE "notifications" ADD CONSTRAINT "chk_notifications_type" ${check([...BASE_TYPES, ...CLINICAL_TYPES])}`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "notifications" SET "type" = 'general' WHERE "type" IN (${CLINICAL_TYPES.map(type => `'${type}'`).join(',')})`)
    await queryRunner.query('ALTER TABLE "notifications" DROP CONSTRAINT "chk_notifications_type"')
    await queryRunner.query(`ALTER TABLE "notifications" ADD CONSTRAINT "chk_notifications_type" ${check(BASE_TYPES)}`)
  }
}
