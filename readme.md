# ProgWeb – E-commerce

    npm install
    cp .env.example .env   # y completar los valores (claves secretas)
    npm run crear-admin    # crea el usuario administrador con los datos del .env
    npm run seed-users     # (opcional) usuarios de prueba, ya vienen cargados en database.db
    npm run seed-orders    # (opcional) 15 pedidos de prueba para las métricas de ventas, ya vienen cargados
    npm run dev            # servidor en http://localhost:3000
    npm run tailwind       # compila el CSS

## Usuarios de prueba

Ya están cargados en `database.db` (si se borran, se recrean con `npm run seed-users`).
Sirven para entrar a la tienda y al dashboard de React. **Solo para desarrollo.**

| Email | Contraseña | Rol |
|---|---|---|
| dashboard@miecommerce.com | admin123 | admin |
| vendedor@miecommerce.com | admin123 | admin |
| cliente@miecommerce.com | cliente123 | consumer (no entra al dashboard) |
| maria@miecommerce.com | cliente123 | consumer |
| juan@miecommerce.com | cliente123 | consumer |

También hay 15 pedidos de prueba de los clientes (`npm run seed-orders` si se borran).

## Modo en vivo (para la presentación)

En desarrollo, el middleware `src/middlewares/trazas.js` avisa por WebSocket cada petición que atiende el
servidor: método, ruta, status, milisegundos y las consultas SQL que ejecutó. La presentación de Pweb-React
(`/presentacion`, tecla **V**) lo usa para mostrar las peticiones reales viajando por las capas.

- Para saber qué SQL corresponde a cada petición se usa `AsyncLocalStorage` de Node.
- El SQL sale de la opción `verbose` de better-sqlite3 (`src/db/connection.js`). Los textos entre comillas
  se tapan con `?` antes de enviarlo, así nunca viajan emails ni hashes.
- `GET /api/presentacion/red` devuelve las IP de la compu en la red local (para el QR del celular);
  en Render devuelve la dirección pública del servicio.
- Con `NODE_ENV=production` no se envía nada, salvo que se active a propósito con `MODO_EN_VIVO=true`
  (así está en el deploy de Render). Contraseñas, tokens y cookies se tapan siempre.

## Deploy en Render

El archivo `render.yaml` (Blueprint) crea los dos servicios:

- **miecommerce-api** (Web Service, Node): `npm install && npm run build` (genera el CSS de Tailwind) y `npm start`.
  `SESSION_SECRET` y `JWT_SECRET` los genera Render al azar; `MODO_EN_VIVO=true` deja andar el modo en vivo.
- **miecommerce-dashboard** (Static Site, repo Pweb-React): `npm install && npm run build`, publica `dist`
  y redirige todas las rutas a `index.html` (React Router). `VITE_API_URL` apunta a la API.

En el plan gratis el servidor se duerme a los 15 minutos sin uso (la primera petición tarda ~1 minuto) y
el disco no es permanente: `database.db` vuelve a la versión del repo en cada deploy.

## Estructura

```
app.js              arma express, middlewares y monta src/routes
docs/               documentación (guía de tailwind)
public/             css e imágenes estáticas
src/
  config/           configuración (sesión)
  db/
    connection.js   conexión a SQLite (database.db)
    init.js         crea las tablas
    schema/         SQL de cada tabla
    seed/           datos iniciales
  models/           SOLO consultas SQL (xxxModel.js)
  services/         lógica de negocio, arma los datos (xxxService.js)
  controllers/      reciben req, llaman al service y responden (xxxController.js)
  routes/           solo URLs (xxxRoutes.js); index.js junta todas
  middlewares/      carrito en sesión, manejo de errores 404/500
  utils/            validaciones
  types/            typedefs JSDoc
  views/            pages/ y partials/ EJS
  websocket.js      tiempo real: carrito (por sesión) y stock (a todos)
```

### Tiempo real con WebSocket

- **Carrito**: al agregar, sumar, restar o quitar, el servidor manda `cart-update` (contador del header) y `cart-sync`
  (página del carrito) **solo a las pestañas de esa sesión**: el WebSocket se asocia a la sesión con la misma cookie de `express-session`.
- **Stock**: cada cambio de stock (carrito o dashboard) se avisa a **todos** los navegadores con `stock-update`
  (`src/services/stockEnVivo.js`). Las tarjetas, la página del producto y el carrito actualizan el número y muestran
  "Agregar" o "Sin stock" sin recargar (`public/js/carrito.js`).
- **Indicador** de conexión abajo a la derecha y, en desarrollo, las **trazas** del modo en vivo de la presentación.

Regla de capas: `routes → controllers → services → models → db`.
Los controllers no tocan la base directo; los models no saben de req/res.

## API REST (Sprint 5)

Todas las rutas están bajo `/api`, responden JSON y tienen CORS habilitado (`src/routes/api/`).
Los controllers de la API (`src/controllers/api/`) usan los mismos services que las vistas EJS: no hay SQL en los controllers.

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| GET | `/api/products` | Listado de productos | 200 |
| GET | `/api/products/:id` | Detalle de un producto | 200 / 400 / 404 |
| POST | `/api/products` | Crea un producto | 201 / 400 |
| PUT | `/api/products/:id` | Modifica un producto (se pueden mandar solo los campos a cambiar) | 200 / 400 / 404 |
| DELETE | `/api/products/:id` | Elimina un producto (no se puede si ya figura en pedidos) | 200 / 404 / 409 |
| GET | `/api/categories` | Listado de categorías | 200 |
| GET | `/api/categories/:id` | Detalle de una categoría | 200 / 400 / 404 |
| POST | `/api/categories` | Crea una categoría | 201 / 400 |
| PUT | `/api/categories/:id` | Modifica una categoría | 200 / 400 / 404 |
| DELETE | `/api/categories/:id` | Elimina una categoría (no se puede si tiene productos) | 200 / 404 / 409 |
| GET | `/api/stats` | `{ "totalProducts": X, "totalCategories": Y }` | 200 |

Ejemplo de body para crear un producto:

```json
{
  "name": "Mate de calabaza",
  "price": 12000,
  "id_Category": 5,
  "images_main": "/images/Hogar.png",
  "description": "Mate artesanal",
  "stock": 10
}
```

Los errores devuelven `{ "error": "mensaje" }` (y `detalles` con la lista de problemas si son errores de validación).

## Seguridad (Sprint 6)

- **Usuarios** en la tabla `users` de SQLite, con rol `consumer` (por defecto) o `admin`.
  Las contraseñas se guardan hasheadas con **bcrypt**; nunca en texto plano.
- **Variables de entorno** en `.env` (no se sube a git; ver `.env.example`): `SESSION_SECRET`, `JWT_SECRET`, `JWT_EXPIRES_IN`, datos del admin.
  Si un valor tiene `#` o espacios, va entre comillas.
- La API usa **JWT** y las vistas EJS usan **sesiones** (`express-session`). Las dos validan las credenciales con el mismo servicio (`src/services/authService.js`).

### Endpoints de autenticación

| Método | Ruta | Descripción | Respuesta |
|---|---|---|---|
| POST | `/api/auth/register` | Registra un usuario (`nombre`, `apellido`, `email`, `password`) con rol consumer | 201 / 400 / 409 (email repetido) |
| POST | `/api/auth/login` | `{ "email", "password" }` → devuelve `{ token, tokenType, expiresIn, usuario }` | 200 / 400 / 401 |
| GET | `/api/auth/me` | Datos del usuario del token | 200 / 401 |

### Endpoints protegidos

Se manda el token en la cabecera `Authorization: Bearer <token>`.

| Ruta | Middleware | Sin token / token inválido o vencido | Usuario consumer | Admin |
|---|---|---|---|---|
| `GET /api/auth/me` | `verifyToken` | 401 | 200 | 200 |
| `POST/PUT/DELETE /api/products` | `verifyToken` + `requireAdmin` | 401 | 403 | 200 / 201 |
| `POST/PUT/DELETE /api/categories` | `verifyToken` + `requireAdmin` | 401 | 403 | 200 / 201 |
| `GET /api/stats/sales` | `verifyToken` + `requireAdmin` | 401 | 403 | 200 |

`GET /api/stats/sales` devuelve las métricas de ventas del dashboard: `resumen` (total vendido, pedidos, ticket promedio, unidades), `masVendidos`, `menosStock`, `ventasPorCategoria`, `pedidosPorEstado` y `ultimosPedidos`.

Los `GET` de productos, categorías y `/api/stats` siguen siendo públicos.

### Acceso a las vistas (sesión)

| Funcionalidad | Anónimo | Autenticado | Admin |
|---|---|---|---|
| Home, productos, categorías, búsqueda | ✅ | ✅ | ✅ |
| Login (`/login`) y registro (`/register`) | ✅ | ❌ (va al inicio) | ❌ (va al inicio) |
| Carrito (`/cart`) y checkout | ❌ (va al login) | ✅ | ✅ |
| Mis pedidos (`/orders`) | ❌ (va al login) | ✅ | ✅ |
| Administración (`/admin`) | ❌ (va al login) | ❌ (403) | ✅ |
| Cerrar sesión (`POST /logout`) | ❌ | ✅ | ✅ |

El header cambia según el rol. Los middlewares de las vistas están en `src/middlewares/sessionAuth.js` y los de la API en `src/middlewares/auth.js`.
