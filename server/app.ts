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

/**
 * A connection that hasn't answered for 3-4 s is dead. Found out soon, since a player who is back on
 * another network has to wait until it is; and dropping a live one by mistake costs only a reconnect.
 */
const PING = { pingInterval: 1000, pingMaxRetries: 3 };

export function createServer() {
  return defineServer({
    transport: new WebSocketTransport({ perMessageDeflate: COMPRESSION, ...PING }),
    rooms: {
      // Practice rooms never match with public ones.
      [ROOM_NAME]: defineRoom(DuelRoom).filterBy(['practice']),
    },
  });
}
