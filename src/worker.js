// Room server for online co-op in Rayman Origins: Wii U Edition, on Cloudflare Workers.
//
// Two consoles open a WebSocket to /room/ABCD. Each room is a Durable Object; what one console sends goes to the other.
// Only button presses pass through here: no game data, no accounts, and nothing is stored.
//
// Every message is binary and starts with "RYO1", a type (1 byte), the room (6 characters, padded with spaces) and a
// number the console picks for each session (4 bytes).
//   1 join    console -> server: version (2 bytes)
//   2 joined  server -> console: player (0 or 1), players in the room
//   3 data    both ways, passed on unchanged
//   4 refused server -> console: reason (1 room full, 2 other version)
//   5 leave   console -> server

const HEAD = 15, MAX_MESSAGE = 1300;
const MAX_RATE = 300;      // messages per second from one console; the game sends about 60
const KEEP_PLACE = 60000;  // ms that a place stays free for a console that lost its connection
const PATH = /^\/room\/([A-Z0-9]{4,6})$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url), room = PATH.exec(url.pathname);
    if (room) {
      if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('This address is for the game.\n', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(request);
    }
    if (url.pathname === '/') return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    return new Response('Not found\n', { status: 404 });
  },
};

export class Room {
  constructor(state) {
    this.state = state;
    this.kept = [null, null]; // places of consoles that lost their connection: { number, until }
    this.rates = new Map();
  }

  // What is known about a connection stays with it, also when Cloudflare puts a quiet room to sleep
  async fetch(request) {
    const pair = new WebSocketPair(), server = pair[1];
    if (this.state.getWebSockets().length >= 8) return new Response('Room full\n', { status: 503 });
    server.serializeAttachment({ room: PATH.exec(new URL(request.url).pathname)[1].padEnd(6), player: -1, number: 0, version: 0 });
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  players(except) {
    return this.state.getWebSockets().map(ws => ({ ws, me: ws.deserializeAttachment() })).filter(o => o.ws !== except && o.me && o.me.player >= 0);
  }

  webSocketMessage(ws, message) {
    if (typeof message === 'string' || message.byteLength < HEAD || message.byteLength > MAX_MESSAGE || !this.allowed(ws)) return;
    const d = new Uint8Array(message), me = ws.deserializeAttachment();
    if (!me || String.fromCharCode(...d.subarray(0, 4)) !== 'RYO1' || String.fromCharCode(...d.subarray(5, 11)) !== me.room) return;
    const number = new DataView(message).getUint32(11);
    if (d[4] === 1 && d.length >= HEAD + 2) return this.join(ws, me, number, d[15] << 8 | d[16], d);
    if (me.player < 0 || number !== me.number) return;
    if (d[4] === 3) {
      for (const other of this.players(ws)) send(other.ws, message);
    } else if (d[4] === 5) {
      ws.serializeAttachment({ ...me, player: -1 });
      ws.close(1000, 'left');
    }
  }

  join(ws, me, number, version, d) {
    let others = this.players(ws);
    if (me.player < 0) {
      for (const o of others.filter(o => o.me.number === number)) { // the same console on a new connection: the old one is dead
        this.kept[o.me.player] = { number, until: Date.now() + KEEP_PLACE };
        o.ws.serializeAttachment({ ...o.me, player: -1 });
        o.ws.close(1000, 'replaced');
      }
      others = this.players(ws);
      if (others.some(o => o.me.version !== version)) return send(ws, answer(4, d, [2]));
      const free = p => !others.some(o => o.me.player === p) && !(this.kept[p] && this.kept[p].number !== number && this.kept[p].until > Date.now());
      let player = this.kept.findIndex((k, p) => k && k.number === number && free(p));
      if (player < 0) player = [0, 1].findIndex(free);
      if (player < 0) return send(ws, answer(4, d, [1]));
      this.kept[player] = null;
      me = { ...me, player, number, version };
      ws.serializeAttachment(me);
    }
    if (number === me.number) send(ws, answer(2, d, [me.player, others.length + 1]));
  }

  allowed(ws) {
    const now = Date.now();
    let r = this.rates.get(ws);
    if (!r || now - r.since >= 1000) this.rates.set(ws, r = { since: now, count: 0 });
    return ++r.count <= MAX_RATE;
  }

  gone(ws) {
    this.rates.delete(ws);
    const me = ws.deserializeAttachment();
    if (!me || me.player < 0) return; // it left by itself
    this.kept[me.player] = { number: me.number, until: Date.now() + KEEP_PLACE };
    ws.serializeAttachment({ ...me, player: -1 });
  }

  webSocketClose(ws) { this.gone(ws); try { ws.close(1000); } catch { /* closed already */ } }
  webSocketError(ws) { this.gone(ws); }
}

function answer(kind, d, body) {
  const out = new Uint8Array(HEAD + body.length);
  out.set(d.subarray(0, HEAD));
  out[4] = kind;
  out.set(body, HEAD);
  return out.buffer;
}

function send(ws, message) {
  try { ws.send(message); } catch { /* it is closing; webSocketClose follows */ }
}

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Rayman Origins: Wii U Edition - online co-op</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b2a22;color:#fff;font:18px/1.5 system-ui,sans-serif}
main{max-width:30em;margin:1em;padding:1.5em 2em;background:#730000}h1{font-size:1.4em;margin:0 0 .5em;color:#ff9a2e}a{color:#ffc56b}</style>
<main><h1>Rayman Origins: Wii U Edition</h1><p>The room server for online co-op is running.</p>
<p>A fan project, not made or supported by Ubisoft or Nintendo. <a href="https://github.com/sennecaelen/Rayman-Origins-Wii-U-Edition">About the game</a></p></main></html>`;
