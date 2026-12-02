import { forwardRef, Inject, Injectable } from '@nestjs/common'
import { HttpService } from '@nestjs/axios'
import { ConfigService } from '@nestjs/config'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { Employee } from 'src/employee/model/employee.entity'
import { PatientService } from 'src/patient/patient.service'
import { UserService } from 'src/user/user.service'
import { RabbitMQService } from 'src/rabbitmq/rabbitmq.service'
import { ForgotPasswordEmailData, InvitationEmailData, PatientEmailData, WelcomeEmailData } from 'src/email/interfaces/email.interface'

/** Enlace de inicio de sesión del correo de bienvenida: el paciente del portal entra por /portal/login; el personal, por /login. */
export function welcomeLoginUrl(localUrl: string | undefined, isPortalPatient: boolean): string {
  const base = (localUrl ?? '').replace(/\/+$/, '')
  return `${base}${isPortalPatient ? '/portal/login' : '/login'}`
}

@Injectable()
export class EmailService {
  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    private readonly patientService: PatientService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly rabbitMQService: RabbitMQService,
    @InjectRepository(Employee)
    private readonly employeeRepository: Repository<Employee>
  ) {}

  /**
   * Primer nombre de la ficha de empleado del usuario en el tenant (RLS del request + filtro explícito por tenant).
   * Vincular una ficha (user_id) exige una membresía activa, así que al crear la membresía —cuando sale la bienvenida—
   * la ficha de este tenant casi nunca está vinculada aún. Respaldo: la única ficha sin vincular del tenant cuyo correo
   * personal coincide con el de la cuenta (la que RR. HH. creó antes de dar acceso). Si hay 0 o varias, no se adivina.
   * Si la ficha se crea o se vincula más tarde no se reenvía la bienvenida: el correo ya salió con «Usuario» (aceptado).
   */
  private async employeeFirstName(userId: string, tenantId: string | undefined, email: string): Promise<string | null> {
    if (!tenantId) return null
    const select = { id: true, firstName: true }
    let employee = await this.employeeRepository.findOne({ where: { userId, tenantId }, select })
    if (!employee && email) {
      const candidates = await this.employeeRepository
        .createQueryBuilder('e')
        .select(['e.id', 'e.firstName'])
        .where('e.tenant_id = :tenantId AND e.user_id IS NULL AND lower(e.personal_email) = lower(:email)', { tenantId, email: email.trim() })
        .limit(2)
        .getMany()
      if (candidates.length === 1) employee = candidates[0]
    }
    const first = employee?.firstName?.trim().split(/\s+/)[0]
    return first || null
  }

  async sendEmailForgotPassword(userId: string, resetLink: string, resetTokenId?: string) {
    try {
      const user = await this.userService.findById(userId)

      if (!user || !user.email) {
        throw new Error('User not found or email missing')
      }

      const emailData: ForgotPasswordEmailData = {
        type: 'forgot-password',
        to: user.email,
        subject: 'Password Reset - Hospital Yellow',
        resetLink: resetLink,
        ...(resetTokenId ? { resetTokenId } : {})
      }

      console.log('Queuing forgot password email for user', userId)

      // Enviar a la cola específica de forgot-password
      await this.rabbitMQService.publish(RabbitMQService.QUEUES.FORGOT_PASSWORD, emailData)

      return {
        message: 'Forgot password email queued successfully',
        emailSentTo: user.email
      }
    } catch (error) {
      console.error('Error queuing forgot password email:', error)
      throw error
    }
  }

  async sendInvitationEmail(email: string, inviteLink: string, invitationId?: string): Promise<{ message: string; emailSentTo: string }> {
    const emailData: InvitationEmailData = {
      type: 'invitation',
      to: email,
      subject: 'Invitación al Hospital Yellow',
      inviteLink,
      invitationId
    }

    await this.rabbitMQService.publish(RabbitMQService.QUEUES.INVITATION, emailData)

    return {
      message: 'Invitation email queued successfully',
      emailSentTo: email
    }
  }

  async sendEmailWelcome(userId: string, tenantId?: string): Promise<any> {
    try {
      const user = await this.userService.findById(userId, tenantId)

      if (!user || !user.email) {
        throw new Error('User not found or email missing')
      }

      const tipo = user.role
      let name: string
      let isPortalPatient = false

      switch (tipo) {
        case 'patient':
          const patient = await this.patientService.findByUserId(userId, tenantId)
          name = patient?.firstname || 'Paciente'
          isPortalPatient = !!patient
          break
        // case 'doctor':
        //   const doctor = await this.doctorService.findByUserId(userId);
        //   name = doctor?.firstname || 'Doctor';
        //   break;
        // case 'nurse':
        //   const nurse = await this.nurseService.findByUserId(userId);
        //   name = nurse?.firstname || 'Enfermero/a';
        //   break;
        default:
          name = (await this.employeeFirstName(userId, tenantId, user.email)) || 'Usuario'
      }

      const emailData: WelcomeEmailData = {
        type: 'welcome',
        to: user.email,
        subject: 'Bienvenido al Hospital Yellow',
        firstname: name,
        loginUrl: welcomeLoginUrl(this.configService.get<string>('LOCAL_URL'), isPortalPatient)
      }

      console.log('Queuing welcome email')

      // Enviar a la cola específica de welcome
      await this.rabbitMQService.publish(RabbitMQService.QUEUES.WELCOME, emailData)

      return {
        message: 'Welcome email queued successfully',
        emailSentTo: user.email
      }
    } catch (error) {
      console.error('Error queuing welcome email:', error)
      throw error
    }
  }

  /** Encola un correo al paciente del portal (resultado nuevo, recordatorio o confirmación de cita). */
  async sendPatientEmail(data: PatientEmailData): Promise<void> {
    const queue = {
      'new-result': RabbitMQService.QUEUES.NEW_RESULT,
      'appointment-reminder': RabbitMQService.QUEUES.APPOINTMENT_REMINDER,
      'appointment-confirmation': RabbitMQService.QUEUES.APPOINTMENT_CONFIRMATION
    }[data.type]
    await this.rabbitMQService.publish(queue, data)
  }
}
