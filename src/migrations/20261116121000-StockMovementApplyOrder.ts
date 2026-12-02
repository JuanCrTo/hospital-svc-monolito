import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Orden del kardex = orden real de aplicación al lote.
 * `created_at` usaba now() (inicio de la transacción): con movimientos simultáneos sobre un lote, una transacción
 * que empezó antes podía aplicarse después y el kardex quedaba desordenado respecto a `balance_after`.
 * Este trigger corre DESPUÉS de trg_stock_movements_apply (orden alfabético), ya con el lote bloqueado,
 * y sella la hora de reloj real.
 */
export class StockMovementApplyOrder20261116121000 implements MigrationInterface {
  name = 'StockMovementApplyOrder20261116121000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION stock_movement_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        NEW."created_at" := clock_timestamp();
        RETURN NEW;
      END
      $$
    `)
    await queryRunner.query(
      'CREATE TRIGGER "trg_stock_movements_stamp" BEFORE INSERT ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION stock_movement_stamp()'
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS "trg_stock_movements_stamp" ON "stock_movements"')
    await queryRunner.query('DROP FUNCTION IF EXISTS stock_movement_stamp()')
  }
}
