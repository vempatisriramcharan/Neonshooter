'use strict';
const { WebSocketServer, WebSocket } = require('ws');
const http = require('http');
const fs   = require('fs');
const path = require('path');

const PORT = 3000;

/* ── Simple static file server so both game + WS share one origin ── */
const MIME = { '.html':'text/html', '.js':'application/javascript',
               '.css':'text/css', '.png':'image/png', '.ico':'image/x-icon' };

const httpServer = http.createServer((req, res) => {
  let filePath = path.join(__dirname, req.url === '/' ? 'index.html' : req.url);
  const ext = path.extname(filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain' });
    res.end(data);
  });
});

/* ── WebSocket server ── */
const wss = new WebSocketServer({ server: httpServer });

// rooms: Map<code, { host: WebSocket, guest: WebSocket|null }>
const rooms = new Map();

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(c) ? genCode() : c;   // retry on collision
}

function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function partner(ws, room) {
  if (!room) return null;
  return room.host === ws ? room.guest : room.host;
}

wss.on('connection', ws => {
  ws._room = null;   // room code this socket belongs to

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      /* ── Create a new room ── */
      case 'create_room': {
        const code = genCode();
        rooms.set(code, { host: ws, guest: null });
        ws._room = code;
        ws._role = 'host';
        send(ws, { type: 'room_created', code });
        console.log(`Room ${code} created`);
        break;
      }

      /* ── Join an existing room ── */
      case 'join_room': {
        const code = (msg.code || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) { send(ws, { type: 'error', msg: 'Room not found' }); break; }
        if (room.guest) { send(ws, { type: 'error', msg: 'Room is full' }); break; }
        room.guest = ws;
        ws._room = code;
        ws._role = 'guest';
        send(ws, { type: 'room_joined', code });
        send(room.host, { type: 'partner_joined' });
        console.log(`Room ${code} — guest joined`);
        break;
      }

      /* ── Generic relay: forward any other message to partner ── */
      default: {
        const room = ws._room ? rooms.get(ws._room) : null;
        const p = partner(ws, room);
        if (p) send(p, msg);
        break;
      }
    }
  });

  ws.on('close', () => {
    const code = ws._room;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const p = partner(ws, room);
    if (p) send(p, { type: 'partner_disconnected' });
    rooms.delete(code);
    console.log(`Room ${code} closed`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`\n🎮 NEON FLUX server running`);
  console.log(`   Game:      http://localhost:${PORT}`);
  console.log(`   WebSocket: ws://localhost:${PORT}\n`);
});
