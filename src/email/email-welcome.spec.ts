jest.mock('src/patient/patient.service', () => ({ PatientService: class {} }), { virtual: true })
jest.mock('src/user/user.service', () => ({ UserService: class {} }), { virtual: true })
jest.mock(
  'src/rabbitmq/rabbitmq.service',
  () => ({
    RabbitMQService: class {
      static QUEUES = { WELCOME: 'welcome' }
    }
  }),
  { virtual: true }
)

import { EmailService, welcomeLoginUrl } from './email.service'

describe('welcomeLoginUrl', () => {
  it('paciente del portal → /portal/login', () => expect(welcomeLoginUrl('https://h.test', true)).toBe('https://h.test/portal/login'))
  it('personal → /login', () => expect(welcomeLoginUrl('https://h.test', false)).toBe('https://h.test/login'))
  it('quita la barra final de LOCAL_URL', () => expect(welcomeLoginUrl('https://h.test//', false)).toBe('https://h.test/login'))
  it('sin LOCAL_URL queda una ruta relativa', () => expect(welcomeLoginUrl(undefined, true)).toBe('/portal/login'))
})

describe('EmailService.sendEmailWelcome', () => {
  const build = (user: any, patient: any, employee: any = null, byEmail: any[] = []) => {
    const publish = jest.fn()
    const employeeFindOne = jest.fn().mockResolvedValue(employee)
    const qb: any = { select: jest.fn(() => qb), where: jest.fn(() => qb), limit: jest.fn(() => qb), getMany: jest.fn().mockResolvedValue(byEmail) }
    const createQueryBuilder = jest.fn(() => qb)
    const service = new EmailService(
      {} as any,
      { get: () => 'https://h.test' } as any,
      { findByUserId: jest.fn().mockResolvedValue(patient) } as any,
      { findById: jest.fn().mockResolvedValue(user) } as any,
      { publish } as any,
      { findOne: employeeFindOne, createQueryBuilder } as any
    )
    return { service, publish, employeeFindOne, createQueryBuilder, qb }
  }

  it('paciente con ficha en el hospital → portal y su nombre', async () => {
    const { service, publish } = build({ email: 'p@t.test', role: 'patient' }, { firstname: 'Ana' })
    await service.sendEmailWelcome('u1', 't1')
    expect(publish).toHaveBeenCalledWith('welcome', expect.objectContaining({ firstname: 'Ana', loginUrl: 'https://h.test/portal/login' }))
  })

  it('personal sin ficha de empleado → respaldo «Usuario» y /login', async () => {
    const { service, publish } = build({ email: 'd@t.test', role: 'doctor' }, null)
    await service.sendEmailWelcome('u2', 't1')
    expect(publish).toHaveBeenCalledWith('welcome', expect.objectContaining({ firstname: 'Usuario', loginUrl: 'https://h.test/login' }))
  })

  it('rol paciente sin ficha en el hospital → /login', async () => {
    const { service, publish } = build({ email: 'x@t.test', role: 'patient' }, null)
    await service.sendEmailWelcome('u3', 't1')
    expect(publish).toHaveBeenCalledWith('welcome', expect.objectContaining({ loginUrl: 'https://h.test/login' }))
  })

  it('personal con ficha de empleado → primer nombre de la ficha del tenant', async () => {
    const { service, publish, employeeFindOne } = build({ email: 'd@t.test', role: 'doctor' }, null, { firstName: ' María José ' })
    await service.sendEmailWelcome('u4', 't1')
    expect(employeeFindOne).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u4', tenantId: 't1' } }))
    expect(publish).toHaveBeenCalledWith('welcome', expect.objectContaining({ firstname: 'María', loginUrl: 'https://h.test/login' }))
  })

  it('personal sin tenant → no consulta fichas y usa «Usuario»', async () => {
    const { service, publish, employeeFindOne } = build({ email: 'd@t.test', role: 'admin' }, null, { firstName: 'Otro' })
    await service.sendEmailWelcome('u5')
    expect(employeeFindOne).not.toHaveBeenCalled()
    expect(publish).toHaveBeenCalledWith('welcome', expect.objectContaining({ firstname: 'Usuario' }))
  })

  it('paciente no consulta la ficha de empleado', async () => {
    const { service, employeeFindOne } = build({ email: 'p@t.test', role: 'patient' }, { firstname: 'Ana' }, { firstName: 'X' })
    await service.sendEmailWelcome('u6', 't1')
    expect(employeeFindOne).not.toHaveBeenCalled()
  })

  it('personal sin ficha vinculada → usa la única ficha sin vincular del tenant con su correo personal', async () => {
    const { service, publish, qb } = build({ email: 'Dir@T.test', role: 'doctor' }, null, null, [{ firstName: 'Carolina Andrea' }])
    await service.sendEmailWelcome('u7', 't1')
    expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('e.user_id IS NULL'), { tenantId: 't1', email: 'Dir@T.test' })
    expect(publish).toHaveBeenCalledWith('welcome', expect.objectContaining({ firstname: 'Carolina' }))
  })

  it('varias fichas sin vincular con el mismo correo → no adivina, «Usuario»', async () => {
    const { service, publish } = build({ email: 'd@t.test', role: 'doctor' }, null, null, [{ firstName: 'A' }, { firstName: 'B' }])
    await service.sendEmailWelcome('u8', 't1')
    expect(publish).toHaveBeenCalledWith('welcome', expect.objectContaining({ firstname: 'Usuario' }))
  })

  it('la ficha vinculada tiene prioridad sobre la coincidencia por correo', async () => {
    const { service, publish, createQueryBuilder } = build({ email: 'd@t.test', role: 'doctor' }, null, { firstName: 'Vinculada' }, [{ firstName: 'Otra' }])
    await service.sendEmailWelcome('u9', 't1')
    expect(createQueryBuilder).not.toHaveBeenCalled()
    expect(publish).toHaveBeenCalledWith('welcome', expect.objectContaining({ firstname: 'Vinculada' }))
  })
})
