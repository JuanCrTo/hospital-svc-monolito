import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Tenant } from '../../tenant/model/tenant.entity'
import { EmployeeLeaveType, EmployeeNoveltyType, EmployeeStatus } from '../constants/employee.constants'
import { Employee } from './employee.entity'

/** Novedad laboral (append-only). */
@Entity('employee_novelties')
@Index('idx_employee_novelties_employee', ['employeeId', 'createdAt'])
export class EmployeeNovelty {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string

  @ManyToOne(() => Employee, employee => employee.novelties, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee

  @Column({ type: 'varchar', length: 30 })
  type: EmployeeNoveltyType

  @Column({ name: 'leave_type', type: 'varchar', length: 20, nullable: true })
  leaveType: EmployeeLeaveType | null

  @Column({ name: 'start_date', type: 'date', nullable: true })
  startDate: string | null

  @Column({ name: 'end_date', type: 'date', nullable: true })
  endDate: string | null

  @Column({ name: 'previous_status', type: 'varchar', length: 20 })
  previousStatus: EmployeeStatus

  @Column({ name: 'new_status', type: 'varchar', length: 20 })
  newStatus: EmployeeStatus

  @Column({ name: 'previous_value', type: 'jsonb', nullable: true })
  previousValue: Record<string, unknown> | null

  @Column({ name: 'new_value', type: 'jsonb', nullable: true })
  newValue: Record<string, unknown> | null

  @Column({ type: 'varchar', length: 1000, nullable: true })
  reason: string | null

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
