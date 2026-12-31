import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '../src/net/protocol';
import { DuelRoom } from './DuelRoom';

/**
 * Snapshots are ~5 KB, 30 times a second, and each is nearly the same as the one before, so
 * compressed as one stream they shrink about 15 times. That matters beyond the bandwidth: each
 * then fits in one packet, so far fewer get lost, and a lost one holds up all that follow.
 */
const COMPRESSION = { threshold: 256, zlibDeflateOptions: { level: 3 } };

export function createServer() {
  return defineServer({
    transport: new WebSocketTransport({ perMessageDeflate: COMPRESSION }),
    rooms: {
      // Practice rooms never match with public ones.
      [ROOM_NAME]: defineRoom(DuelRoom).filterBy(['practice']),
    },
  });
}
