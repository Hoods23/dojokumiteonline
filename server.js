
const http = require('http');
const WebSocket = require('ws');

const PORT = process.env.PORT || 10000;
const MAX_MESSAGE_BYTES = 32 * 1024;

const rooms = new Map();
const clients = new Map();

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/health') {
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8'
    });
    res.end('Dojo Kumite Online - Servidor funcionando!');
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocket.Server({
  server,
  maxPayload: MAX_MESSAGE_BYTES
});

function send(ws, data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function safeRoom(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function leave(ws) {
  const info = clients.get(ws);
  if (!info) return;

  clients.delete(ws);

  const room = rooms.get(info.room);
  if (!room) return;

  room.delete(ws);

  for (const peer of room) {
    send(peer, { t: 'saiu' });
  }

  if (room.size === 0) {
    rooms.delete(info.room);
  }
}

wss.on('connection', (ws) => {
  ws.isAlive = true;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;

    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (!msg || typeof msg.t !== 'string') return;

    // Entrada na sala
    if (msg.t === 'entrar') {
      if (clients.has(ws)) return;

      const roomCode = safeRoom(msg.sala);

      if (!roomCode) {
        send(ws, {
          t: 'erro',
          motivo: 'Código de sala inválido.'
        });
        return;
      }

      let room = rooms.get(roomCode);

      if (!room) {
        room = new Set();
        rooms.set(roomCode, room);
      }

      if (room.size >= 2) {
        send(ws, {
          t: 'erro',
          motivo: 'Essa sala já está cheia.'
        });
        return;
      }

      const role = room.size === 0
        ? 'anfitriao'
        : 'convidado';

      room.add(ws);

      clients.set(ws, {
        room: roomCode,
        role
      });

      send(ws, {
        t: 'entrou',
        papel: role
      });

      // Avisar os dois jogadores
      if (room.size === 2) {
        for (const player of room) {
          send(player, { t: 'par' });
        }
      }

      return;
    }

    // Só jogadores dentro de uma sala podem trocar mensagens
    const info = clients.get(ws);
    if (!info) return;

    const room = rooms.get(info.room);
    if (!room) return;

    // Encaminhar mensagens para o adversário
    for (const peer of room) {
      if (peer !== ws) {
        send(peer, msg);
      }
    }
  });

  ws.on('close', () => leave(ws));
  ws.on('error', () => leave(ws));
});

// Verificação de conexão
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      leave(ws);
      ws.terminate();
      continue;
    }

    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `Dojo Kumite Online rodando na porta ${PORT}`
  );
});

server.on('close', () => {
  clearInterval(heartbeat);
});
