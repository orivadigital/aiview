import { z } from 'zod';

/**
 * Things a person can ask of an agent from AIView. A connector only receives
 * the commands its capabilities declare.
 */
export const Command = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pause'), sessionId: z.string() }),
  z.object({ type: z.literal('resume'), sessionId: z.string() }),
  z.object({
    type: z.literal('approve'),
    sessionId: z.string(),
    approvalId: z.string(),
    /** Edited input, when the person changed something before allowing it. */
    input: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal('deny'),
    sessionId: z.string(),
    approvalId: z.string(),
    reason: z.string().optional(),
  }),
  z.object({ type: z.literal('steer'), sessionId: z.string(), note: z.string() }),
]);
export type Command = z.infer<typeof Command>;

export interface CommandResult {
  ok: boolean;
  /** Reason code when the command was not carried out. */
  error?: 'unsupported' | 'unknown_session' | 'unknown_approval' | 'failed';
}
