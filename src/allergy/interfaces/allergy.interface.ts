import { AllergyCategory, AllergyClinicalStatus, AllergyVerificationStatus } from '../constants/allergy.constants'

export interface AllergyFilters {
  clinicalStatus?: AllergyClinicalStatus
  verificationStatus?: AllergyVerificationStatus
  category?: AllergyCategory
  includeEnteredInError?: boolean
}
