import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm'
import { decimalTransformer } from '../../common/transformers/decimal.transformer'
import { Department } from '../../iam/model/department.entity'
import { Facility } from '../../facility/model/facility.entity'
import { Tenant } from '../../tenant/model/tenant.entity'
import { UserEntity } from '../../user/model/user.entity'
import { EmployeeContractType, EmployeeDocumentType, EmployeeSex, EmployeeStatus, EmployeeWorkSchedule } from '../constants/employee.constants'
import { EmployeeNovelty } from './employee-novelty.entity'

/** Ficha de empleado (talento humano), independiente de la cuenta de acceso. */
@Entity('employees')
@Unique('uq_employees_tenant_document', ['tenantId', 'documentType', 'documentNumber'])
@Unique('uq_employees_tenant_code', ['tenantId', 'employeeCode'])
@Index('idx_employees_tenant_status', ['tenantId', 'status'])
export class Employee {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null

  @ManyToOne(() => UserEntity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity | null

  @Column({ name: 'employee_code', type: 'varchar', length: 20 })
  employeeCode: string

  @Column({ name: 'document_type', type: 'varchar', length: 5 })
  documentType: EmployeeDocumentType

  @Column({ name: 'document_number', type: 'varchar', length: 30 })
  documentNumber: string

  @Column({ name: 'first_name', type: 'varchar', length: 120 })
  firstName: string

  @Column({ name: 'last_name', type: 'varchar', length: 120 })
  lastName: string

  @Column({ name: 'birth_date', type: 'date', nullable: true })
  birthDate: string | null

  @Column({ type: 'varchar', length: 1, nullable: true })
  sex: EmployeeSex | null

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null

  @Column({ name: 'personal_email', type: 'varchar', length: 320, nullable: true })
  personalEmail: string | null

  @Column({ type: 'varchar', length: 300, nullable: true })
  address: string | null

  @Column({ name: 'emergency_contact_name', type: 'varchar', length: 200, nullable: true })
  emergencyContactName: string | null

  @Column({ name: 'emergency_contact_phone', type: 'varchar', length: 30, nullable: true })
  emergencyContactPhone: string | null

  @Column({ name: 'emergency_contact_relationship', type: 'varchar', length: 60, nullable: true })
  emergencyContactRelationship: string | null

  @Column({ name: 'position_title', type: 'varchar', length: 160 })
  positionTitle: string

  @Column({ name: 'position_code', type: 'varchar', length: 60, nullable: true })
  positionCode: string | null

  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId: string | null

  @ManyToOne(() => Department, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'department_id' })
  department: Department | null

  @Column({ name: 'primary_facility_id', type: 'uuid', nullable: true })
  primaryFacilityId: string | null

  @ManyToOne(() => Facility, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'primary_facility_id' })
  primaryFacility: Facility | null

  @Column({ name: 'contract_type', type: 'varchar', length: 30 })
  contractType: EmployeeContractType

  @Column({ name: 'hire_date', type: 'date' })
  hireDate: string

  @Column({ name: 'termination_date', type: 'date', nullable: true })
  terminationDate: string | null

  @Column({ name: 'termination_reason', type: 'varchar', length: 500, nullable: true })
  terminationReason: string | null

  @Column({ name: 'work_schedule', type: 'varchar', length: 20 })
  workSchedule: EmployeeWorkSchedule

  @Column({ name: 'base_salary', type: 'numeric', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  baseSalary: number | null

  @Column({ type: 'varchar', length: 20, default: 'activo' })
  status: EmployeeStatus

  @Column({ type: 'varchar', length: 120, nullable: true })
  profession: string | null

  @Column({ name: 'professional_license_number', type: 'varchar', length: 60, nullable: true })
  professionalLicenseNumber: string | null

  @Column({ name: 'professional_license_expires_at', type: 'date', nullable: true })
  professionalLicenseExpiresAt: string | null

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null

  @OneToMany(() => EmployeeNovelty, novelty => novelty.employee)
  novelties: EmployeeNovelty[]

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date
}
