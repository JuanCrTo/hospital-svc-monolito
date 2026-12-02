import { Request } from 'express'
import { AuthContext } from 'src/iam/interfaces/auth-context.interface'
import { PatientContext } from './patient-context.interface'

export interface PortalRequest extends Request {
  auth?: AuthContext
  patient?: PatientContext
}
