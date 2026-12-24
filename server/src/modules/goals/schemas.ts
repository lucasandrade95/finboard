import { z } from 'zod'
import { calendarDateSchema } from '../transactions/schemas.js'

export const createGoalSchema = z.object({
  name: z.string().trim().min(1).max(80),
  targetCents: z.number().int().positive(),
  savedCents: z.number().int().nonnegative().default(0),
  // Prazo é opcional: meta "sem data" é válida (fundo de emergência, por exemplo).
  deadline: calendarDateSchema.nullable().default(null),
})

export const updateGoalSchema = createGoalSchema

export const contributionSchema = z.object({
  amountCents: z.number().int().positive(),
})

export type CreateGoalInput = z.infer<typeof createGoalSchema>
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>
