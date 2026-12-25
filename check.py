#!/usr/bin/env python3
"""Checks a running room server the way the game reaches it:   python3 check.py my-server.example.org [seconds]
Plays both consoles of one room at 60 messages per second over ws:// and shows what came through and how fast."""
import base64, os, random, select, socket, string, struct, sys, time


def connect(host, room):
    name, _, port = host.partition(':')
    s = socket.create_connection((name, int(port or 80)), 10); s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    s.sendall(f'GET /room/{room} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '
              f'{base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: Wii-U-Edition\r\n\r\n'.encode())
    d = b''
    while b'\r\n\r\n' not in d:
        more = s.recv(2000)
        if not more: break
        d += more
    first = d.split(b'\r\n')[0].decode('latin1')
    if ' 101' not in first:
        sys.exit(f'The server says: {first}' + ('\nIt sends http on to https: turn off "Always Use HTTPS" for this address.' if ' 30' in first else ''))
    return s, bytearray(d.split(b'\r\n\r\n', 1)[1])


def send(s, d):
    m = os.urandom(4)
    s.sendall(b'\x82' + (bytes((128 | len(d),)) if len(d) < 126 else b'\xfe' + struct.pack('>H', len(d))) + m + bytes(x ^ m[i & 3] for i, x in enumerate(d)))


def messages(b):
    while len(b) >= 2:
        n, h = b[1] & 127, 2
        if n == 126:
            if len(b) < 4: return
            n, h = b[2] << 8 | b[3], 4
        if len(b) < h + n: return
        if b[0] == 0x82: yield bytes(b[h:h + n])
        del b[:h + n]


def main(host, seconds=5):
    host = host.replace('ws://', '').strip('/')
    room = ''.join(random.choices(string.ascii_uppercase, k=4)); consoles, delays, sent = [], [], 0
    for who in range(2):
        s, b = connect(host, room); head = room.encode() + b'  ' + os.urandom(4)
        send(s, b'RYO1\1' + head + b'\0\5'); got = None
        while got is None:
            more = s.recv(2000)
            if not more: sys.exit('The server closed the connection.')
            b += more; got = next(messages(b), None)
        if got[4] != 2 or got[15] != who: sys.exit('refused: ' + got[4:].hex())
        consoles.append((s, b, b'RYO1\3' + head))
    start = time.perf_counter(); end = start + float(seconds); n = 0
    while (now := time.perf_counter()) < end + 1:
        if now < end and now >= start + n / 60:
            for s, b, head in consoles: send(s, head + struct.pack('>d', time.perf_counter()) + bytes(80)); sent += 1
            n += 1
        for s, b, head in consoles:
            if select.select([s], [], [], 0.0005)[0]:
                b += s.recv(65536)
                for d in messages(b):
                    if d[4] == 3: delays.append(time.perf_counter() - struct.unpack('>d', d[15:23])[0])
    for s, b, head in consoles: send(s, b'RYO1\5' + head[5:]); s.close()
    delays.sort()
    if not delays: sys.exit('nothing came through')
    print('%d of %d messages, %.1f ms from console to console (worst 1%%: %.1f ms)' % (len(delays), sent, delays[len(delays) // 2] * 1000, delays[len(delays) * 99 // 100] * 1000))


if __name__ == '__main__':
    main(*sys.argv[1:]) if len(sys.argv) > 1 else print(__doc__)
