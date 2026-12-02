import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { UserEntity } from '../../user/model/user.entity'
import { Procedure } from './procedure.entity'

/** Adenda al informe de un procedimiento realizado (solo inserción). */
@Entity('procedure_addenda')
@Index('idx_procedure_addenda_procedure', ['procedureId', 'createdAt'])
export class ProcedureAddendum {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'procedure_id', type: 'uuid' })
  procedureId: string

  @ManyToOne(() => Procedure, procedure => procedure.addenda, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'procedure_id' })
  procedure: Procedure

  @Column({ name: 'author_id', type: 'uuid' })
  authorId: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_id' })
  author: UserEntity

  @Column({ type: 'text' })
  content: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
