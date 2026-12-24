import { z } from 'zod'
import { calendarDateSchema } from '../transactions/schemas.js'

/** Horizonte máximo da projeção: além de 3 meses a série recorrente vira chute. */
export const MAX_PROJECTION_DAYS = 90

export const projectionQuerySchema = z.object({
  // "Hoje" do ponto de vista do cliente: o fuso do navegador decide quando o dia vira.
  from: calendarDateSchema.optional(),
  days: z.coerce.number().int().min(1).max(MAX_PROJECTION_DAYS).default(30),
})
