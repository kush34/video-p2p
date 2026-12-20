import { z } from 'zod';

/**
 * Zod schemas for every payload the signaling server accepts.
 *
 * Sanitation rules:
 *  - strings are trimmed (and emails lower-cased) before use
 *  - every field has an explicit size limit
 *  - room codes are restricted to URL/file-safe characters
 *  - media flags must be real booleans (never coerce, `"false"` is truthy)
 *  - unknown keys are rejected on objects that end up in server state
 */

export const EMAIL_MAX_LENGTH = 254;
export const ROOM_CODE_MAX_LENGTH = 64;
export const SDP_MAX_LENGTH = 100_000;
export const ICE_CANDIDATE_MAX_LENGTH = 4_000;

export const ROOM_CODE_PATTERN = /^[A-Za-z0-9._-]+$/;

export const emailSchema = z
  .string({ required_error: 'email is required', invalid_type_error: 'email must be a string' })
  .trim()
  .toLowerCase()
  .min(3, 'email is too short')
  .max(EMAIL_MAX_LENGTH, 'email is too long')
  .email('email is not a valid address');

export const roomCodeSchema = z
  .string({ required_error: 'room code is required', invalid_type_error: 'room code must be a string' })
  .trim()
  .min(1, 'room code is required')
  .max(ROOM_CODE_MAX_LENGTH, `room code must be at most ${ROOM_CODE_MAX_LENGTH} characters`)
  .regex(ROOM_CODE_PATTERN, 'room code may only contain letters, numbers, ".", "_" and "-"');

/** { mic?, cam?, screen? } — booleans only, unknown keys rejected. */
export const mediaStateSchema = z
  .object({
    mic: z.boolean().optional(),
    cam: z.boolean().optional(),
    screen: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.mic !== undefined || value.cam !== undefined || value.screen !== undefined, {
    message: 'media state must include at least one of mic, cam, screen',
  });

/** RTCSessionDescription JSON: { type, sdp } */
export const sdpDescriptionSchema = z
  .object({
    type: z.enum(['offer', 'answer', 'pranswer', 'rollback'], {
      errorMap: () => ({ message: 'invalid SDP type' }),
    }),
    sdp: z.string({ required_error: 'sdp is required' }).min(1, 'sdp is empty').max(SDP_MAX_LENGTH, 'sdp is too large'),
  })
  .strict();

/**
 * RTCIceCandidate JSON. Unknown keys are stripped rather than rejected because
 * older browsers occasionally add extra ICE attributes; the known fields are
 * still type/size checked.
 */
export const iceCandidateSchema = z.object({
  candidate: z
    .string({ required_error: 'candidate is required' })
    .max(ICE_CANDIDATE_MAX_LENGTH, 'candidate is too large'),
  sdpMid: z.string().max(64, 'sdpMid is too long').nullish(),
  sdpMLineIndex: z.number().int().min(0).max(65_535).nullish(),
  usernameFragment: z.string().max(256, 'usernameFragment is too long').nullish(),
});

// Socket.IO handlers receive positional arguments, so event payloads are tuples.
export const enterEventSchema = z.tuple([emailSchema, roomCodeSchema]);
export const sdpEventSchema = z.tuple([sdpDescriptionSchema, roomCodeSchema]);
export const iceCandidateEventSchema = z.tuple([iceCandidateSchema, roomCodeSchema]);
export const mediaStateEventSchema = z.tuple([mediaStateSchema]);
export const roomCodeEventSchema = z.tuple([roomCodeSchema]);
