import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { UserEntity } from '../../user/model/user.entity'
import { PqrsAuthorType } from '../constants/pqrs.constants'
import { PqrsRequest } from './pqrs-request.entity'

/** Seguimiento de la PQRS (append-only). */
@Entity('pqrs_messages')
@Index('idx_pqrs_messages_pqrs', ['pqrsId', 'createdAt'])
export class PqrsMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'pqrs_id', type: 'uuid' })
  pqrsId: string

  @ManyToOne(() => PqrsRequest, pqrs => pqrs.messages, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pqrs_id' })
  pqrs: PqrsRequest

  @Column({ name: 'author_user_id', type: 'uuid' })
  authorUserId: string

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_user_id' })
  author: UserEntity

  @Column({ name: 'author_type', type: 'varchar', length: 10 })
  authorType: PqrsAuthorType

  @Column({ type: 'varchar', length: 4000 })
  message: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
