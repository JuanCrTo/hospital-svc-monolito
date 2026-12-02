import { FacilityKey, PatientKey } from '../data/people'

export interface Credential {
  role: string
  email: string
  password: string
  scope: string
}

export interface LabAnalyteRef {
  id: string
  code: string
  name: string
  unit: string | null
  ranges: Array<{ sex: string | null; ageMinYears: number | null; ageMaxYears: number | null; minValue: number | null; maxValue: number | null; criticalLow: number | null; criticalHigh: number | null }>
}

export interface MedicationRef {
  id: string
  code: string
  name: string
  activeIngredient: string
  doseUnit: string | null
  maxDailyDose: number | null
}

export interface DispenseEvent {
  facility: FacilityKey
  medicationCode: string
  quantity: number
  prescriptionId: string
  at: Date
  by: string
}

/** Identificadores generados que las secciones posteriores necesitan referenciar. */
export interface SeedState {
  platformUserId: string
  tenantId: string
  facilities: Record<FacilityKey, string>
  departments: Record<string, string>
  roles: Record<string, string>
  users: Record<string, string>
  memberships: Record<string, string>
  specialties: Record<string, string>
  providerProfiles: Record<string, string>
  payers: Record<string, string>
  agreements: Record<string, string>
  patients: Record<PatientKey, { id: string; userId: string | null; birthDate: string; fullName: string }>
  coverages: Partial<Record<PatientKey, string>>
  medications: Record<string, MedicationRef>
  labTests: Record<string, { id: string; name: string; specimenType: string; container: string | null; analytes: LabAnalyteRef[] }>
  encounters: Record<string, string>
  orders: Record<string, string>
  appointments: Record<string, string>
  admissions: Record<string, string>
  dispenses: DispenseEvent[]
  invoices: Record<string, { id: string; number: string | null; total: number; balance: number; patientKey: PatientKey; lines: Array<{ id: string; total: number }> }>
  credentials: Credential[]
}

export function createState(): SeedState {
  return {
    platformUserId: '',
    tenantId: '',
    facilities: {} as Record<FacilityKey, string>,
    departments: {},
    roles: {},
    users: {},
    memberships: {},
    specialties: {},
    providerProfiles: {},
    payers: {},
    agreements: {},
    patients: {} as SeedState['patients'],
    coverages: {},
    medications: {},
    labTests: {},
    encounters: {},
    orders: {},
    appointments: {},
    admissions: {},
    dispenses: [],
    invoices: {},
    credentials: []
  }
}
