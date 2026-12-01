const { WebSocketServer } = require('ws');

let wss; // instancia del servidor WebSocket

/**
 * Inicializa el WebSocketServer asociándolo al servidor HTTP existente.
 * Cada conexión se asocia a la sesión (express-session) de quien abrió la página:
 * leemos la cookie de la petición de conexión con el mismo middleware de sesión de Express.
 * Así los avisos del carrito (que es de cada sesión) le llegan solo a esa persona.
 * @param {import('http').Server} server - servidor HTTP de Node
 * @param {Function} sessionMiddleware - el middleware de express-session (src/config/session.js)
 */
function init(server, sessionMiddleware) {
  wss = new WebSocketServer({ server });

  wss.on('connection', (ws, req) => {
    // req es la petición HTTP que abrió el WebSocket: trae la cookie de sesión del navegador
    sessionMiddleware(req, {}, () => {
      ws.sessionId = req.sessionID;
    });

    console.log(`[WS] Cliente conectado  (activos: ${wss.clients.size})`);

    ws.on('close', () => {
      console.log(`[WS] Cliente desconectado (activos: ${wss.clients.size})`);
    });
  });
}

/**
 * Envía un mensaje JSON a TODOS los clientes conectados.
 * Sirve para datos públicos, como el stock de un producto.
 * @param {object} data - objeto que se serializa y envía
 */
function broadcast(data) {
  if (!wss) return;
  const msg = JSON.stringify(data);
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(msg);   // 1 = OPEN
  }
}

/**
 * Envía un mensaje JSON solo a las pestañas abiertas por una sesión (por ejemplo su carrito).
 * @param {string} sessionId - req.sessionID de quien hizo el cambio
 * @param {object} data - objeto que se serializa y envía
 */
function enviarASesion(sessionId, data) {
  if (!wss || !sessionId) return;
  const msg = JSON.stringify(data);
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.sessionId === sessionId) client.send(msg);
  }
}

/**
 * Devuelve el Set de clientes activos (útil para debug / validación).
 */
function getClients() {
  return wss ? wss.clients : new Set();
}

module.exports = { init, broadcast, enviarASesion, getClients };
