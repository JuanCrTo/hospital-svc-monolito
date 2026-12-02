/** Escapa comodines de LIKE/ILIKE (se usa con ESCAPE '\'). */
export const escapeLike = (text: string): string => text.replace(/[\\%_]/g, match => `\\${match}`)
