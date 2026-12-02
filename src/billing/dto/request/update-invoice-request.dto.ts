import { OmitType, PartialType } from '@nestjs/swagger'
import { CreateInvoiceRequestDto } from './create-invoice-request.dto'

/** Solo aplica a borradores. Si se envía `lines`, reemplaza todas las líneas. */
export class UpdateInvoiceRequestDto extends PartialType(OmitType(CreateInvoiceRequestDto, ['patientId'] as const)) {}
