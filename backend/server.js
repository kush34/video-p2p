import express from 'express';
import { Server } from 'socket.io';
import cors from 'cors';
import http from 'http';

import {
  enterEventSchema,
  sdpEventSchema,
  iceCandidateEventSchema,
  mediaStateEventSchema,
  roomCodeEventSchema,
} from './validation/schemas.js';
import { withValidation, NOT_IN_ROOM_MESSAGE } from './validation/index.js';

/** Hard cap on a single Socket.IO packet; also bounded per field by the schemas. */
export const DEFAULT_MAX_HTTP_BUFFER_SIZE = 1_000_000;

export const registerSocketHandlers = (io, { logger = console } = {}) => {
  // socket.id -> { code, email, mic, cam, screen }
  const userState = new Map();

  io.on('connection', (socket) => {
    logger.log(`connected: ${socket.id}`);

    const rejectNotInRoom = (event) => {
      logger.warn(`[validation] rejected "${event}" from ${socket.id}: not a member of the room`);
      socket.emit('validation-error', { event, message: NOT_IN_ROOM_MESSAGE });
    };

    // Only relay signaling for the room this socket actually joined.
    const roomStateFor = (event, code) => {
      const state = userState.get(socket.id);
      if (!state || state.code !== code) {
        rejectNotInRoom(event);
        return null;
      }
      return state;
    };

    socket.on(
      'enter',
      withValidation(socket, 'enter', enterEventSchema, (email, code) => {
        const previous = userState.get(socket.id);
        if (previous && previous.code !== code) socket.leave(previous.code);
        socket.join(code);
        userState.set(socket.id, { code, email, mic: true, cam: true, screen: false });
        logger.log(`${email} joined ${code}`);
        socket.to(code).emit('enter', email, code);
      }, logger),
    );

    const relaySdp = (event) =>
      withValidation(
        socket,
        event,
        sdpEventSchema,
        (description, code) => {
          if (!roomStateFor(event, code)) return;
          socket.to(code).emit(event, description);
        },
        logger,
      );

    socket.on('offer', relaySdp('offer'));
    socket.on('answer', relaySdp('answer'));
    socket.on('new-offer', relaySdp('new-offer'));
    socket.on('new-answer', relaySdp('new-answer'));

    socket.on(
      'icecandidate',
      withValidation(
        socket,
        'icecandidate',
        iceCandidateEventSchema,
        (candidate, code) => {
          if (!roomStateFor('icecandidate', code)) return;
          socket.to(code).emit('icecandidate', candidate);
        },
        logger,
      ),
    );

    // ── Media state change ────────────────────────────────────────────────
    // payload: { mic?, cam?, screen? }  (only changed keys needed)
    socket.on(
      'media-state',
      withValidation(
        socket,
        'media-state',
        mediaStateEventSchema,
        (patch) => {
          const state = userState.get(socket.id);
          if (!state) {
            rejectNotInRoom('media-state');
            return;
          }
          Object.assign(state, patch);
          socket.to(state.code).emit('peer-media-state', {
            email: state.email,
            mic: state.mic,
            cam: state.cam,
            screen: state.screen,
          });
        },
        logger,
      ),
    );

    // ── End call ──────────────────────────────────────────────────────────
    const doLeave = () => {
      const state = userState.get(socket.id);
      if (state) {
        socket.to(state.code).emit('endcall');
        socket.to(state.code).emit('peer-left', { email: state.email });
        userState.delete(socket.id);
      }
    };

    socket.on(
      'endcall',
      withValidation(
        socket,
        'endcall',
        roomCodeEventSchema,
        (code) => {
          const state = roomStateFor('endcall', code);
          if (!state) return;
          socket.to(code).emit('endcall');
          socket.to(code).emit('peer-left', { email: state.email });
          socket.leave(code);
          userState.delete(socket.id);
        },
        logger,
      ),
    );

    socket.on(
      'leave-room',
      withValidation(
        socket,
        'leave-room',
        roomCodeEventSchema,
        (code) => {
          socket.leave(code);
          doLeave();
          logger.log(`${socket.id} left ${code}`);
        },
        logger,
      ),
    );

    socket.on('disconnecting', () => {
      doLeave();
      logger.log(`disconnecting: ${socket.id}`);
    });

    socket.on('disconnect', () => {
      logger.log(`disconnected: ${socket.id}`);
    });
  });

  return userState;
};

export const createSignalingServer = ({
  corsOrigin = process.env.Frontend_URL,
  logger = console,
  maxHttpBufferSize = DEFAULT_MAX_HTTP_BUFFER_SIZE,
} = {}) => {
  const app = express();
  app.use(cors({ origin: corsOrigin, credentials: true }));

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: corsOrigin, credentials: true },
    maxHttpBufferSize,
  });

  const userState = registerSocketHandlers(io, { logger });

  return { app, httpServer, io, userState };
};
