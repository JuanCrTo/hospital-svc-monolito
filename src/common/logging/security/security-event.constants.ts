/** Ventana y umbrales del límite de intentos (respaldado por security_events, válido con varias instancias). */
export const THROTTLE_WINDOW_MINUTES = 15
export const SIGN_IN_MAX_FAILURES_PER_EMAIL = 5
export const SIGN_IN_MAX_FAILURES_PER_IP = 20
export const PASSWORD_RESET_MAX_REQUESTS_PER_EMAIL = 3
export const PASSWORD_RESET_MAX_REQUESTS_PER_IP = 10
export const PASSWORD_RESET_MAX_FAILED_CONFIRMS_PER_IP = 10

/** Subida rechazada por el antivirus (FileStorageService.assertNoMalware). outcome = 'blocked'. */
export const MALWARE_DETECTED_EVENT = 'malware_detected' as const
