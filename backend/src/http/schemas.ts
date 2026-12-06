import { z } from 'zod';
import { DIRECTIONS, SIGNALS, VEHICLE_TYPES } from '../domain/types.js';

const directionEnum = z.enum(DIRECTIONS);
const signalEnum = z.enum(SIGNALS);
const vehicleTypeEnum = z.enum(VEHICLE_TYPES);
const modeEnum = z.enum(['AUTOMATIC', 'MANUAL', 'EMERGENCY', 'DEGRADED']);

export const telemetryEventSchema = z
  .object({
    event_id: z.string().trim().min(1),
    junction_id: z.string().trim().min(1),
    event_type: z.enum(['VEHICLE_ARRIVED', 'VEHICLE_CLEARED']),
    vehicle_id: z.string().trim().min(1),
    vehicle_type: vehicleTypeEnum,
    direction: directionEnum,
    sequence_no: z.number().int().nonnegative(),
    timestamp: z
      .string()
      .min(1)
      .refine((v) => !Number.isNaN(Date.parse(v)), {
        message: 'timestamp must be a valid ISO-8601 date string',
      }),
  })
  .strict();

export const manualGreenRequestSchema = z
  .object({
    command_id: z.string().trim().min(1),
    type: z.literal('MANUAL_GREEN_REQUEST'),
    operator_id: z.string().trim().min(1),
    direction: directionEnum,
    duration_seconds: z.number().int().min(1).max(300).optional(),
  })
  .strict();

export const returnToAutomaticSchema = z
  .object({
    command_id: z.string().trim().min(1),
    type: z.literal('RETURN_TO_AUTOMATIC'),
    operator_id: z.string().trim().min(1),
  })
  .strict();

export const junctionCommandSchema = z.discriminatedUnion('type', [
  manualGreenRequestSchema,
  returnToAutomaticSchema,
]);

export const controllerAckSchema = z
  .object({
    junction_id: z.string().trim().min(1),
    command_id: z.string().trim().min(1),
    status: z.enum(['ACK', 'NACK', 'OFFLINE']),
    actual_signals: z
      .object({
        NORTH: signalEnum.optional(),
        SOUTH: signalEnum.optional(),
        EAST: signalEnum.optional(),
        WEST: signalEnum.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const controllerBehaviorSchema = z
  .object({
    behavior: z.enum(['NORMAL', 'HOLD', 'NACK_NEXT', 'OFFLINE', 'DELAY']),
    delay_ms: z.number().int().nonnegative().max(60000).optional(),
  })
  .strict();

export const createJunctionSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9_-]+$/, 'id must contain only letters, numbers, _ or -'),
    name: z.string().trim().min(1).max(100),
    phases: z
      .array(
        z
          .object({
            id: z.string().trim().min(1).max(32),
            directions: z.array(directionEnum).min(1),
          })
          .strict(),
      )
      .min(2),
    timings: z
      .object({
        yellow_s: z.number().int().min(5).max(30).optional(),
        all_red_s: z.number().int().min(2).max(20).optional(),
        min_green_s: z.number().int().min(1).max(120).optional(),
        max_green_s: z.number().int().min(5).max(300).optional(),
        ack_timeout_ms: z.number().int().min(500).max(30000).optional(),
        starvation_s: z.number().int().min(5).max(300).optional(),
        manual_max_s: z.number().int().min(10).max(600).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seenDirs = new Set<string>();
    const seenPhaseIds = new Set<string>();
    for (let i = 0; i < data.phases.length; i++) {
      const p = data.phases[i];
      if (seenPhaseIds.has(p.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['phases', i, 'id'],
          message: `Duplicate phase id: ${p.id}`,
        });
      }
      seenPhaseIds.add(p.id);
      for (const dir of p.directions) {
        if (seenDirs.has(dir)) {
          ctx.addIssue({
            code: 'custom',
            path: ['phases', i, 'directions'],
            message: `Direction ${dir} cannot belong to more than one phase`,
          });
        }
        seenDirs.add(dir);
      }
    }
  });

export const historyQuerySchema = z.object({
  type: z.string().optional(),
  direction: directionEnum.optional(),
  mode: modeEnum.optional(),
  q: z.string().optional(),
  from: z.coerce.number().finite().optional(),
  to: z.coerce.number().finite().optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
});
