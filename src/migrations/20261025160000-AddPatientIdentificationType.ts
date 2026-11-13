import { MigrationInterface, QueryRunner } from 'typeorm'

export class AddPatientIdentificationType20261025160000 implements MigrationInterface {
  name = 'AddPatientIdentificationType20261025160000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "patients" ADD COLUMN "identification_type" varchar(40) NOT NULL DEFAULT 'cedula'`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "patients" DROP COLUMN "identification_type"')
  }
}
