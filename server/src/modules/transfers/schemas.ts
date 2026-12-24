import { z } from 'zod'
import { calendarDateSchema } from '../transactions/schemas.js'

export const createTransferSchema = z
  .object({
    fromAccountId: z.number().int().positive(),
    toAccountId: z.number().int().positive(),
    amountCents: z.number().int().positive(),
    occurredOn: calendarDateSchema,
    description: z.string().trim().min(1).max(200).default('Transferência'),
  })
  // Transferir para a mesma conta geraria um par que se anula: é erro de digitação.
  .refine((input) => input.fromAccountId !== input.toAccountId, {
    path: ['toAccountId'],
    message: 'a conta de destino deve ser diferente da origem',
  })

export type CreateTransferInput = z.infer<typeof createTransferSchema>
