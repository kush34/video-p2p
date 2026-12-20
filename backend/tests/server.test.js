import test from 'node:test';
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';

import { createSignalingServer } from '../server.js';

const silentLogger = { log() {}, warn() {}, error() {} };

const waitFor = (socket, event, timeout = 2000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for "${event}"`)), timeout);
    socket.once(event, (...args) => {
      clearTimeout(timer);
      resolve(args.length > 1 ? args : args[0]);
    });
  });

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const startServer = async (t) => {
  const { httpServer, io, userState } = createSignalingServer({ corsOrigin: '*', logger: silentLogger });
  await new Promise((resolve) => httpServer.listen(0, resolve));
  const { port } = httpServer.address();
  const url = `http://localhost:${port}`;

  const sockets = [];
  const connect = async () => {
    const socket = ioClient(url, { transports: ['websocket'], forceNew: true });
    sockets.push(socket);
    await waitFor(socket, 'connect');
    return socket;
  };

  t.after(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await new Promise((resolve) => io.close(resolve));
  });

  return { url, connect, userState };
};

test('valid enter sanitizes payload and relays to the room', async (t) => {
  const { connect, userState } = await startServer(t);
  const alice = await connect();
  const bob = await connect();

  alice.emit('enter', 'alice@example.com', 'ROOM_1');
  await delay(50);

  const joined = waitFor(alice, 'enter');
  bob.emit('enter', '  Bob@Example.COM ', '  ROOM_1  ');
  assert.deepEqual(await joined, ['bob@example.com', 'ROOM_1']);
  assert.equal(userState.get(bob.id).code, 'ROOM_1');
  assert.equal(userState.get(bob.id).email, 'bob@example.com');
  assert.deepEqual(userState.get(bob.id).mic, true);
});

test('invalid enter is rejected, echoed as validation-error and not joined', async (t) => {
  const { connect, userState } = await startServer(t);
  const alice = await connect();
  const bob = await connect();

  const errors = [];
  alice.on('enter', (email) => errors.push(email));
  const validationError = waitFor(bob, 'validation-error');

  bob.emit('enter', 'not-an-email', 'room');
  assert.deepEqual(await validationError, { event: 'enter', message: 'Invalid payload' });
  await delay(100);
  assert.deepEqual(errors, []);
  assert.equal(userState.get(bob.id), undefined);
});

test('invalid room codes are rejected before socket.join', async (t) => {
  const { connect } = await startServer(t);
  const alice = await connect();

  for (const code of ['', '   ', 'room/../x', 'room<script>', 42, null, 'a'.repeat(65)]) {
    const validationError = waitFor(alice, 'validation-error');
    alice.emit('enter', 'a@b.com', code);
    assert.deepEqual(await validationError, { event: 'enter', message: 'Invalid payload' });
  }
});

test('media-state only updates real booleans and never room identity', async (t) => {
  const { connect, userState } = await startServer(t);
  const alice = await connect();
  const bob = await connect();

  alice.emit('enter', 'alice@example.com', 'room');
  await delay(50);
  bob.emit('enter', 'bob@example.com', 'room');
  await delay(50);

  const peerState = waitFor(alice, 'peer-media-state');
  bob.emit('media-state', { mic: false, screen: true });
  assert.deepEqual(await peerState, { email: 'bob@example.com', mic: false, cam: true, screen: true });

  const validationError = waitFor(bob, 'validation-error');
  bob.emit('media-state', { mic: 'false' });
  assert.deepEqual(await validationError, { event: 'media-state', message: 'Invalid payload' });

  const validationError2 = waitFor(bob, 'validation-error');
  bob.emit('media-state', { email: 'evil@example.com', code: 'other-room' });
  await validationError2;

  const state = userState.get(bob.id);
  assert.equal(state.email, 'bob@example.com');
  assert.equal(state.code, 'room');
  assert.equal(state.mic, false);
});

test('media-state before enter is rejected', async (t) => {
  const { connect, userState } = await startServer(t);
  const bob = await connect();

  const validationError = waitFor(bob, 'validation-error');
  bob.emit('media-state', { mic: false });
  assert.deepEqual(await validationError, { event: 'media-state', message: 'You are not in this room' });
  assert.equal(userState.get(bob.id), undefined);
});

test('SDP and ICE payloads are validated and relayed to room peers', async (t) => {
  const { connect } = await startServer(t);
  const alice = await connect();
  const bob = await connect();

  alice.emit('enter', 'alice@example.com', 'room');
  await delay(50);
  bob.emit('enter', 'bob@example.com', 'room');
  await waitFor(alice, 'enter');

  const offer = { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n' };
  const offerReceived = waitFor(alice, 'offer');
  bob.emit('offer', offer, 'room');
  assert.deepEqual(await offerReceived, offer);

  const candidate = { candidate: 'candidate:1 1 udp 1 127.0.0.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 };
  const candidateReceived = waitFor(alice, 'icecandidate');
  bob.emit('icecandidate', candidate, 'room');
  assert.deepEqual(await candidateReceived, candidate);

  const badOfferError = waitFor(bob, 'validation-error');
  bob.emit('offer', { type: 'bogus', sdp: 'v=0' }, 'room');
  assert.deepEqual(await badOfferError, { event: 'offer', message: 'Invalid payload' });

  const badCandidateError = waitFor(bob, 'validation-error');
  bob.emit('icecandidate', 'not-an-object', 'room');
  assert.deepEqual(await badCandidateError, { event: 'icecandidate', message: 'Invalid payload' });
});

test('signaling into a room the socket has not joined is rejected', async (t) => {
  const { connect } = await startServer(t);
  const alice = await connect();
  const bob = await connect();

  alice.emit('enter', 'alice@example.com', 'room-a');
  await delay(50);
  bob.emit('enter', 'bob@example.com', 'room-b');
  await delay(50);

  let leaked = false;
  alice.on('offer', () => {
    leaked = true;
  });

  const validationError = waitFor(bob, 'validation-error');
  bob.emit('offer', { type: 'offer', sdp: 'v=0' }, 'room-a');
  assert.deepEqual(await validationError, { event: 'offer', message: 'You are not in this room' });
  await delay(100);
  assert.equal(leaked, false);
});

test('oversized SDP is rejected without crashing the server', async (t) => {
  const { connect } = await startServer(t);
  const alice = await connect();
  alice.emit('enter', 'alice@example.com', 'room');
  await delay(50);

  const validationError = waitFor(alice, 'validation-error');
  alice.emit('offer', { type: 'offer', sdp: 'v'.repeat(100_001) }, 'room');
  assert.deepEqual(await validationError, { event: 'offer', message: 'Invalid payload' });
});
