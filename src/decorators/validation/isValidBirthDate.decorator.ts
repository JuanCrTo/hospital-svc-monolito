import { registerDecorator, ValidationArguments, ValidationOptions } from 'class-validator'
import { checkBirthDate } from 'src/utils/birth-date.util'
import { HOSPITAL_TIME_ZONE, MAX_AGE_YEARS } from 'src/patient/patient.constants'

const MESSAGES = {
  invalid_format: (p: string) => `${p} must be a date in YYYY-MM-DD format`,
  impossible_date: (p: string) => `${p} must be a real calendar date`,
  future: (p: string) => `${p} must be a date in the past or today`,
  too_old: (p: string) => `${p} must not be more than ${MAX_AGE_YEARS} years ago`
} as const

/** Fecha de nacimiento: calendario real, no futura (día local del hospital) y no anterior a MAX_AGE_YEARS. */
export function IsValidBirthDate(validationOptions?: ValidationOptions, timeZone: string = HOSPITAL_TIME_ZONE) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isValidBirthDate',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: unknown) => checkBirthDate(value, new Date(), timeZone) === 'valid',
        defaultMessage(args: ValidationArguments) {
          const result = checkBirthDate(args.value, new Date(), timeZone)
          return result === 'valid' ? '' : MESSAGES[result](args.property)
        }
      }
    })
  }
}
