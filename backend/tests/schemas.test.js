import test from 'node:test';
import assert from 'node:assert/strict';

import {
  emailSchema,
  roomCodeSchema,
  mediaStateSchema,
  sdpDescriptionSchema,
  iceCandidateSchema,
  enterEventSchema,
  sdpEventSchema,
  iceCandidateEventSchema,
  EMAIL_MAX_LENGTH,
  ROOM_CODE_MAX_LENGTH,
  SDP_MAX_LENGTH,
} from '../validation/schemas.js';

test('email is trimmed, lower-cased and validated', () => {
  assert.deepEqual(emailSchema.parse('  Alice@Example.COM  '), 'alice@example.com');
  assert.equal(emailSchema.safeParse('not-an-email').success, false);
  assert.equal(emailSchema.safeParse(`${'a'.repeat(EMAIL_MAX_LENGTH)}@b.co`).success, false);
  assert.equal(emailSchema.safeParse('<script>@x.com').success, false);
  assert.equal(emailSchema.safeParse(42).success, false);
  assert.equal(emailSchema.safeParse(undefined).success, false);
});

test('room codes are trimmed, bounded and character restricted', () => {
  assert.equal(roomCodeSchema.parse('  team-1_2.3  '), 'team-1_2.3');
  assert.equal(roomCodeSchema.safeParse('').success, false);
  assert.equal(roomCodeSchema.safeParse('   ').success, false);
  assert.equal(roomCodeSchema.safeParse('room/../admin').success, false);
  assert.equal(roomCodeSchema.safeParse('<img src=x>').success, false);
  assert.equal(roomCodeSchema.safeParse('a'.repeat(ROOM_CODE_MAX_LENGTH + 1)).success, false);
  assert.equal(roomCodeSchema.safeParse({ code: 'x' }).success, false);
});

test('media state only accepts booleans and rejects unknown keys', () => {
  assert.deepEqual(mediaStateSchema.parse({ mic: false }), { mic: false });
  assert.deepEqual(mediaStateSchema.parse({ mic: true, cam: false, screen: true }), {
    mic: true,
    cam: false,
    screen: true,
  });
  // "false" must not be coerced to true
  assert.equal(mediaStateSchema.safeParse({ mic: 'false' }).success, false);
  assert.equal(mediaStateSchema.safeParse({ mic: 1 }).success, false);
  // cannot overwrite room identity stored in server state
  assert.equal(mediaStateSchema.safeParse({ mic: true, email: 'evil@example.com' }).success, false);
  assert.equal(mediaStateSchema.safeParse({ mic: true, code: 'other-room' }).success, false);
  assert.equal(mediaStateSchema.safeParse({}).success, false);
  assert.equal(mediaStateSchema.safeParse(null).success, false);
});

test('SDP descriptions are structurally validated and size capped', () => {
  const offer = { type: 'offer', sdp: 'v=0\r\n' };
  assert.deepEqual(sdpDescriptionSchema.parse(offer), offer);
  assert.equal(sdpDescriptionSchema.safeParse({ type: 'bogus', sdp: 'v=0' }).success, false);
  assert.equal(sdpDescriptionSchema.safeParse({ type: 'offer', sdp: '' }).success, false);
  assert.equal(sdpDescriptionSchema.safeParse({ type: 'offer', sdp: 'v'.repeat(SDP_MAX_LENGTH + 1) }).success, false);
  assert.equal(sdpDescriptionSchema.safeParse({ type: 'offer', sdp: 'v=0', extra: true }).success, false);
  assert.equal(sdpDescriptionSchema.safeParse('<script>alert(1)</script>').success, false);
});

test('ICE candidates are validated and unknown attributes are stripped', () => {
  const candidate = {
    candidate: 'candidate:1 1 udp 2130706431 192.168.0.1 54321 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
    usernameFragment: 'abcd',
  };
  assert.deepEqual(iceCandidateSchema.parse(candidate), candidate);
  assert.deepEqual(iceCandidateSchema.parse({ candidate: '', sdpMid: null, sdpMLineIndex: null }), {
    candidate: '',
    sdpMid: null,
    sdpMLineIndex: null,
  });
  assert.equal(iceCandidateSchema.safeParse({ candidate: 123 }).success, false);
  assert.equal(iceCandidateSchema.safeParse({ candidate: 'x'.repeat(4001) }).success, false);
  assert.equal(iceCandidateSchema.safeParse({ candidate: 'x', sdpMLineIndex: -1 }).success, false);
  assert.equal(iceCandidateSchema.safeParse({ candidate: 'x', sdpMLineIndex: 1.5 }).success, false);
});

test('positional event tuples reject missing or extra arguments', () => {
  assert.deepEqual(enterEventSchema.parse(['A@B.com', ' room ']), ['a@b.com', 'room']);
  assert.equal(enterEventSchema.safeParse(['a@b.com']).success, false);
  assert.equal(enterEventSchema.safeParse(['a@b.com', 'room', 'extra']).success, false);
  assert.equal(sdpEventSchema.safeParse([{ type: 'offer', sdp: 'v=0' }, 'room']).success, true);
  assert.equal(iceCandidateEventSchema.safeParse([{ candidate: 'c' }, 'room']).success, true);
});
