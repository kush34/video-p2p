/**
 * Helpers for validating Socket.IO event payloads with zod.
 */
export const INVALID_PAYLOAD_MESSAGE = 'Invalid payload';
export const NOT_IN_ROOM_MESSAGE = 'You are not in this room';

/** Compact, log-safe description of zod issues (no client data beyond field paths). */
export const formatIssues = (error) =>
  error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');

/**
 * Wrap a Socket.IO handler so its positional arguments are parsed by `schema`
 * before the handler sees them.
 *
 * On failure the client gets a generic `validation-error` (schema internals are
 * only logged server-side) and the handler is never invoked.
 */
export const withValidation = (socket, event, schema, handler, logger = console) => (...args) => {
  const result = schema.safeParse(args);
  if (!result.success) {
    logger.warn(`[validation] rejected "${event}" from ${socket.id}: ${formatIssues(result.error)}`);
    socket.emit('validation-error', { event, message: INVALID_PAYLOAD_MESSAGE });
    return undefined;
  }
  return handler(...result.data);
};
