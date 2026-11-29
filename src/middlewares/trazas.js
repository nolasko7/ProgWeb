// Trazas de peticiones para el "modo en vivo" de la presentación (Pweb-React /presentacion).
// Por cada petición que termina, avisa por el WebSocket: método, ruta, status, cuánto tardó
// y las consultas SQL que se ejecutaron mientras se atendía.
//
// ¿Cómo sabemos qué SQL pertenece a qué petición? Con AsyncLocalStorage (viene con Node):
// guarda un "contexto" que acompaña a la petición aunque haya código asíncrono en el medio
// (por ejemplo el await de bcrypt). Cuando la base ejecuta una consulta, la anotamos en el
// contexto de la petición que la causó.
const { AsyncLocalStorage } = require('node:async_hooks');
const { broadcast } = require('../websocket');

const contexto = new AsyncLocalStorage();
let siguienteId = 1;

// Solo en desarrollo (nunca mandamos SQL a los navegadores en producción)
const ACTIVO = process.env.NODE_ENV !== 'production';

// Archivos estáticos (css, imágenes, js...) no interesan: tienen extensión en la ruta
const ES_ARCHIVO = /\.[a-z0-9]+$/i;

// La llama la conexión a la base (opción "verbose" de better-sqlite3) con cada consulta ejecutada.
// Ojo: verbose entrega el SQL con los valores ya puestos (emails, hashes de contraseña...).
// Antes de mandarlo, tapamos todos los textos entre comillas con '?'.
function ocultarValores(sql) {
    return String(sql)
        .replace(/'(?:[^']|'')*'/g, "'?'")
        .replace(/\s+/g, ' ')
        .trim();
}

function registrarConsulta(sql) {
    const traza = contexto.getStore();
    if (traza && traza.consultas.length < 20) {
        traza.consultas.push(ocultarValores(sql));
    }
}

function trazarPeticiones(req, res, next) {
    if (!ACTIVO || req.method === 'OPTIONS' || ES_ARCHIVO.test(req.path)) {
        return next();
    }

    const traza = { id: siguienteId++, inicio: process.hrtime.bigint(), consultas: [] };

    // 'finish' se dispara cuando la respuesta ya se envió completa
    res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - traza.inicio) / 1e6;
        broadcast({
            type: 'traza',
            id: traza.id,
            metodo: req.method,
            ruta: req.originalUrl,
            status: res.statusCode,
            ms: Math.round(ms * 10) / 10,
            tipo: req.originalUrl.startsWith('/api') ? 'api' : 'vista',
            usuario: (req.session && req.session.user && req.session.user.name) || (req.user && req.user.name) || null,
            consultas: traza.consultas,
            hora: Date.now(),
        });
    });

    // Todo lo que pase de acá en adelante (middlewares, controller, base) corre dentro de este contexto
    contexto.run(traza, next);
}

module.exports = { trazarPeticiones, registrarConsulta, ACTIVO };
