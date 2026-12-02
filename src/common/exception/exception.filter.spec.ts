import { ArgumentsHost, HttpException, NotFoundException } from '@nestjs/common'
import { AllExceptionsFilter } from './exception.filter'

function mockHost() {
  const json = jest.fn()
  const status = jest.fn().mockReturnValue({ json })
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }), getRequest: () => ({ url: '/test' }) })
  } as unknown as ArgumentsHost
  return { host, status, json }
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter()

  it('usa la cadena como mensaje cuando la respuesta es texto (HttpException("texto", 429))', () => {
    const { host, status, json } = mockHost()
    filter.catch(new HttpException('Demasiadas solicitudes', 429), host)
    expect(status).toHaveBeenCalledWith(429)
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Demasiadas solicitudes', statusCode: 429, success: false, path: '/test', data: null })
    )
  })

  it('usa el message de una respuesta objeto', () => {
    const { host, status, json } = mockHost()
    filter.catch(new NotFoundException('No existe'), host)
    expect(status).toHaveBeenCalledWith(404)
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ message: 'No existe', statusCode: 404 }))
  })

  it('devuelve 500 genérico para errores desconocidos', () => {
    const { host, status, json } = mockHost()
    filter.catch(new Error('boom'), host)
    expect(status).toHaveBeenCalledWith(500)
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Error interno del servidor', errorCode: 'INTERNAL_ERROR' }))
  })
})
