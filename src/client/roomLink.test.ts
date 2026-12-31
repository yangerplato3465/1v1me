import { describe, expect, it } from 'vitest';
import { readRoomLink, roomLink } from './roomLink';

describe('room links', () => {
  it('points at this page, with the code and nothing else', () => {
    expect(roomLink('https://example.com/', '1234')).toBe('https://example.com/?room=1234');
    expect(roomLink('http://10.0.0.5:5174/game/?predict=0&room=9999#x', '1234')).toBe('http://10.0.0.5:5174/game/?room=1234');
  });

  it('gives the code back, and the address without it', () => {
    expect(readRoomLink(roomLink('https://example.com/game/', '1234'))).toEqual({ code: '1234', rest: 'https://example.com/game/' });
    expect(readRoomLink('https://example.com/?predict=0&room=1234')).toEqual({ code: '1234', rest: 'https://example.com/?predict=0' });
  });

  it('ignores anything that is not a room code', () => {
    for (const bad of ['', 'abcd', '0123', '12345', '<b>']) expect(readRoomLink(`https://example.com/?room=${encodeURIComponent(bad)}`).code).toBeNull();
    expect(readRoomLink('https://example.com/').code).toBeNull();
  });
});
