// Trazas de peticiones para el "modo en vivo" de la presentación (Pweb-React /presentacion).
// Por cada petición que termina, avisa por el WebSocket:
//  - la REQUEST tal como llegó (línea inicial, headers, parámetros y body)
//  - la RESPONSE tal como salió (status, headers y body)
//  - CÓMO SE ARMÓ: cada middleware y handler de Express que se ejecutó, cada consulta SQL y la
//    llamada que generó la respuesta (res.json, res.render, res.redirect), con los milisegundos.
// Los datos sensibles (contraseñas, tokens, cookies) se tapan antes de mandarlos.
//
// ¿Cómo sabemos qué pertenece a qué petición? Con AsyncLocalStorage (viene con Node):
// guarda un "contexto" que acompaña a la petición aunque haya código asíncrono en el medio
// (por ejemplo el await de bcrypt). Cuando pasa algo (un middleware, una consulta), lo anotamos
// en el contexto de la petición que lo causó.
const { AsyncLocalStorage } = require('node:async_hooks');
const { broadcast } = require('../websocket');

const contexto = new AsyncLocalStorage();
let siguienteId = 1;

// En desarrollo está siempre activo. En producción solo si se pide a propósito con MODO_EN_VIVO=true
// (por ejemplo en el deploy de Render, para mostrar el modo en vivo de la presentación).
// Igual, contraseñas, tokens y cookies se tapan antes de mandar nada.
const ACTIVO = process.env.NODE_ENV !== 'production' || process.env.MODO_EN_VIVO === 'true';

// Archivos estáticos (css, imágenes, js...) no interesan: tienen extensión en la ruta
const ES_ARCHIVO = /\.[a-z0-9]+$/i;

// Límites para no mandar mensajes enormes por el WebSocket
const MAX_PASOS = 80;
const MAX_BODY = 6000; // caracteres del body de la respuesta (una vista HTML puede ser larga)

// ---------- Ocultar datos sensibles ----------

// verbose de better-sqlite3 entrega el SQL con los valores ya puestos (emails, hashes...):
// tapamos todos los textos entre comillas con '?'.
function ocultarValores(sql) {
    return String(sql)
        .replace(/'(?:[^']|'')*'/g, "'?'")
        .replace(/\s+/g, ' ')
        .trim();
}

// password, passwordHash, token, accessToken, refreshToken, secret... (tokenType: "Bearer" no es secreto)
const CLAVE_SENSIBLE = /pass|secret|hash|^token$|[a-z]Token$/i;

// Recorre un objeto (body de request o JSON de respuesta) y tapa las claves sensibles
function taparSensibles(valor) {
    if (Array.isArray(valor)) return valor.slice(0, 50).map(taparSensibles);
    if (valor && typeof valor === 'object') {
        const copia = {};
        for (const [clave, dato] of Object.entries(valor)) {
            copia[clave] = CLAVE_SENSIBLE.test(clave) && dato ? '••••••' : taparSensibles(dato);
        }
        return copia;
    }
    return valor;
}

// Headers: la cookie de sesión y el JWT viajan acá, se muestra el nombre pero no el valor
function taparHeader(nombre, valor) {
    if (nombre === 'set-cookie') {
        return (Array.isArray(valor) ? valor : [valor]).map((c) => String(c).replace(/^([^=]+)=[^;]*/, '$1=••••••')).join(' | ');
    }
    const texto = Array.isArray(valor) ? valor.join(', ') : String(valor);
    if (nombre === 'authorization') return texto.replace(/^(\w+)\s+.+$/, '$1 ••••••');
    if (nombre === 'cookie') return texto.replace(/=([^;]*)/g, '=••••••');
    return texto.length > 160 ? texto.slice(0, 160) + '…' : texto;
}

function headersVisibles(headers) {
    const salida = {};
    for (const [nombre, valor] of Object.entries(headers)) {
        if (valor !== undefined) salida[nombre] = taparHeader(nombre.toLowerCase(), valor);
    }
    return salida;
}

// ---------- Anotar pasos en la petición actual ----------

function msDesde(traza) {
    return Math.round(Number(process.hrtime.bigint() - traza.inicio) / 1e4) / 100; // 2 decimales
}

function anotar(paso) {
    const traza = contexto.getStore();
    if (traza && traza.pasos.length < MAX_PASOS) {
        traza.pasos.push({ t: msDesde(traza), ...paso });
    }
}

// La llama la conexión a la base (opción "verbose" de better-sqlite3) con cada consulta ejecutada
function registrarConsulta(sql) {
    const traza = contexto.getStore();
    if (traza && traza.consultas.length < 20) {
        const texto = ocultarValores(sql);
        traza.consultas.push(texto);
        anotar({ tipo: 'sql', texto });
    }
}

// Express (con su paquete "router") ejecuta cada middleware y handler a través de
// Layer.prototype.handleRequest. Lo envolvemos para anotar el nombre de cada función que corre:
// así se ve el recorrido real (express.static, cors, express.json, session, verifyToken, el controller...).
function instrumentarExpress() {
    let Layer;
    try {
        Layer = require('router/lib/layer');
    } catch {
        return; // otra versión de Express: el modo en vivo sigue andando, sin el recorrido de middlewares
    }
    const original = Layer.prototype.handleRequest;
    if (!original || original.trazado) return;

    function handleRequestTrazado(req, res, next) {
        if (contexto.getStore() && this.handle.length <= 3) {
            if (this.route) {
                // Una ruta que coincidió (ej: GET /api/products/:id): de acá en adelante corren sus handlers
                anotar({
                    tipo: 'ruta',
                    metodo: req.method,
                    ruta: (req.baseUrl || '') + this.route.path,
                    params: { ...req.params },
                });
            } else if (this.name === 'router') {
                // Un Router montado con app.use('/api', ...): req.baseUrl ya trae el prefijo
                anotar({ tipo: 'router', ruta: req.baseUrl || '/' });
            } else {
                anotar({ tipo: 'funcion', nombre: this.name && this.name !== '<anonymous>' ? this.name : 'función anónima' });
            }
        }
        return original.call(this, req, res, next);
    }
    handleRequestTrazado.trazado = true;
    Layer.prototype.handleRequest = handleRequestTrazado;
}

if (ACTIVO) instrumentarExpress();

// Guarda una copia de lo que se va escribiendo en la respuesta (hasta MAX_BODY bytes)
function capturarBody(res, traza) {
    const partes = [];
    let tamano = 0;
    const guardar = (chunk, encoding) => {
        if (!chunk || typeof chunk === 'function') return;
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof encoding === 'string' ? encoding : 'utf8');
        traza.bytes += buffer.length;
        if (tamano < MAX_BODY) {
            partes.push(buffer);
            tamano += buffer.length;
        }
    };
    const write = res.write;
    const end = res.end;
    res.write = function (chunk, encoding, ...resto) {
        guardar(chunk, encoding);
        return write.call(this, chunk, encoding, ...resto);
    };
    res.end = function (chunk, encoding, ...resto) {
        guardar(chunk, encoding);
        return end.call(this, chunk, encoding, ...resto);
    };
    return () => Buffer.concat(partes).toString('utf8');
}

// Anota qué llamada del controller (o middleware) generó la respuesta
function envolverRespuestas(res, traza) {
    const envolver = (metodo, describir) => {
        const original = res[metodo];
        res[metodo] = function (...args) {
            if (!traza.respondio) {
                traza.respondio = true;
                contexto.run(traza, () => anotar({ tipo: 'respuesta', texto: describir(...args) }));
            }
            return original.apply(this, args);
        };
    };
    envolver('render', (vista) => `res.render('${vista}') → HTML`);
    envolver('json', () => `res.status(${res.statusCode}).json(...)`);
    envolver('redirect', (a, b) => `res.redirect('${typeof a === 'number' ? b : a}')`);
    envolver('sendStatus', (codigo) => `res.sendStatus(${codigo})`);
    envolver('send', () => `res.status(${res.statusCode}).send(...)`);
}

// Convierte el body capturado en algo para mostrar: JSON (con datos sensibles tapados) o texto
function bodyParaMostrar(texto, tipoContenido, recortado) {
    if (!texto) return null;
    if (/json/.test(tipoContenido || '')) {
        try {
            return { formato: 'json', valor: taparSensibles(JSON.parse(texto)) };
        } catch {
            // si se recortó, el JSON no se puede leer: va como texto
        }
    }
    return { formato: /html/.test(tipoContenido || '') ? 'html' : 'texto', valor: texto, recortado };
}

function trazarPeticiones(req, res, next) {
    if (!ACTIVO || req.method === 'OPTIONS' || ES_ARCHIVO.test(req.path)) {
        return next();
    }

    const traza = {
        id: siguienteId++,
        inicio: process.hrtime.bigint(),
        consultas: [],
        pasos: [{ t: 0, tipo: 'llega', texto: `${req.method} ${req.originalUrl}` }],
        bytes: 0,
        respondio: false,
    };
    const leerBody = capturarBody(res, traza);
    envolverRespuestas(res, traza);

    // 'finish' se dispara cuando la respuesta ya se envió completa
    res.on('finish', () => {
        const ms = msDesde(traza);
        traza.pasos.push({ t: ms, tipo: 'enviada', texto: `${res.statusCode} · ${traza.bytes} bytes` });
        const tipoContenido = String(res.getHeader('content-type') || '');
        const tieneBody = req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0;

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
            request: {
                linea: `${req.method} ${req.originalUrl} HTTP/${req.httpVersion}`,
                headers: headersVisibles(req.headers),
                query: req.query && Object.keys(req.query).length ? req.query : null,
                body: tieneBody ? taparSensibles(req.body) : null,
            },
            response: {
                linea: `HTTP/${req.httpVersion} ${res.statusCode} ${res.statusMessage || ''}`.trim(),
                headers: headersVisibles(res.getHeaders()),
                bytes: traza.bytes,
                body: bodyParaMostrar(leerBody(), tipoContenido, traza.bytes > MAX_BODY),
            },
            pasos: traza.pasos,
        });
    });

    // Todo lo que pase de acá en adelante (middlewares, controller, base) corre dentro de este contexto
    contexto.run(traza, next);
}

module.exports = { trazarPeticiones, registrarConsulta, ACTIVO };
