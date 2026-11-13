import { MigrationInterface, QueryRunner } from 'typeorm'

export class AllowStandalonePatients20261025161000 implements MigrationInterface {
  name = 'AllowStandalonePatients20261025161000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "patients" ALTER COLUMN "user_id" DROP NOT NULL')
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "patients" ALTER COLUMN "user_id" SET NOT NULL')
  }
}
