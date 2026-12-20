import 'dotenv/config';
import http from 'http';
import { Server } from 'socket.io';
import { createApp } from './app.js';
import { socketAuth } from './middleware/socketAuth.js';
import { initializeUserStore } from './store/users.js';

const app = createApp();

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.Frontend_URL, credentials: true },
});

// Authenticate sockets that present a token; anonymous sockets are allowed
// unless SOCKET_AUTH_REQUIRED=true.
io.use(socketAuth);

// socket.id -> { code, email, mic, cam, screen }
const userState = new Map();

io.on('connection', (socket) => {
  console.log(`connected: ${socket.id}`);

  socket.on('enter', (email, code) => {
    socket.join(code);
    userState.set(socket.id, { code, email, mic: true, cam: true, screen: false });
    console.log(`${email} joined ${code}`);
    socket.to(code).emit('enter', email, code);
  });

  socket.on('offer', (offer, code) => socket.to(code).emit('offer', offer));
  socket.on('answer', (answer, code) => socket.to(code).emit('answer', answer));
  socket.on('new-offer', (offer, code) => socket.to(code).emit('new-offer', offer));
  socket.on('new-answer', (answer, code) => socket.to(code).emit('new-answer', answer));
  socket.on('icecandidate', (candidate, code) => socket.to(code).emit('icecandidate', candidate));

  // ── Media state change ──────────────────────────────────────────────────
  // payload: { mic?, cam?, screen? }  (only changed keys needed)
  socket.on('media-state', (payload) => {
    const state = userState.get(socket.id);
    if (!state) return;
    Object.assign(state, payload);
    // broadcast to everyone else in the room with the sender's email
    socket.to(state.code).emit('peer-media-state', {
      email: state.email,
      mic: state.mic,
      cam: state.cam,
      screen: state.screen,
    });
  });

  // ── End call ────────────────────────────────────────────────────────────
  const doLeave = () => {
    const state = userState.get(socket.id);
    if (state) {
      socket.to(state.code).emit('endcall');
      socket.to(state.code).emit('peer-left', { email: state.email });
      userState.delete(socket.id);
    }
  };

  socket.on('endcall', (code) => {
    socket.to(code).emit('endcall');
    const state = userState.get(socket.id);
    if (state) {
      socket.to(code).emit('peer-left', { email: state.email });
      userState.delete(socket.id);
    }
  });

  socket.on('leave-room', (code) => {
    socket.leave(code);
    doLeave();
    console.log(`${socket.id} left ${code}`);
  });

  socket.on('disconnecting', () => {
    doLeave();
    console.log(`disconnecting: ${socket.id}`);
  });

  socket.on('disconnect', () => {
    console.log(`disconnected: ${socket.id}`);
  });
});

const PORT = Number(process.env.PORT) || 3000;

async function start() {
  try {
    await initializeUserStore();
  } catch (err) {
    console.error('[auth] failed to initialize user store:', err.message);
    process.exit(1);
  }

  server.listen(PORT, () => console.log(`Listening on ${PORT}`));
}

start();

export { app, server, io };
