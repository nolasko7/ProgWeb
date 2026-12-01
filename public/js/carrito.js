// Agregar al carrito sin recargar la página.
// Intercepta los formularios POST /cart/add y los manda con fetch: la pantalla se queda donde
// estaba y el mensaje aparece flotando arriba. Si este archivo no carga, el formulario sigue
// funcionando como siempre (recarga la página y muestra el mensaje flash del servidor).
(function () {
    // Mensaje flotante (usa la misma animación "cartel-agregado" que los mensajes flash)
    function mostrarMensaje(texto, esError) {
        const anterior = document.getElementById('mensaje-carrito');
        if (anterior) anterior.remove();

        const cartel = document.createElement('div');
        cartel.id = 'mensaje-carrito';
        cartel.setAttribute('role', 'status');
        cartel.className = esError
            ? 'cartel-agregado fixed top-28 sm:top-20 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] bg-red-100 border border-red-400 text-red-800 px-4 py-3 rounded-xl font-semibold shadow-lg text-center'
            : 'cartel-agregado fixed top-28 sm:top-20 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] bg-emerald-100 border border-emerald-400 text-emerald-800 px-4 py-3 rounded-xl font-semibold shadow-lg text-center';
        cartel.textContent = texto;
        document.body.appendChild(cartel);

        // La animación dura 4 segundos; después lo sacamos del HTML
        setTimeout(() => cartel.remove(), 4000);
    }

    // Muestra el stock nuevo de un producto en todo lo que haya en la página:
    // tarjetas, página del producto y filas del carrito. La usan el fetch de abajo (quien agregó)
    // y el WebSocket de layouts.ejs (todos los demás navegadores, mensaje "stock-update").
    window.actualizarStock = function (productId, stock) {
        const agotado = stock <= 0;

        // Tarjetas y página del producto: <... data-producto="id">
        document.querySelectorAll('[data-producto="' + productId + '"]').forEach((producto) => {
            const numero = producto.querySelector('[data-stock]');
            if (numero) {
                numero.textContent = stock;
                // El renglón "Stock: N" se pone rojo si no queda
                numero.parentElement.classList.toggle('text-red-500', agotado);
                numero.parentElement.classList.toggle('text-gray-700', !agotado);
            }

            // Se muestra el botón "Agregar" o el de "Sin stock" (atributo hidden)
            const conStock = producto.querySelector('[data-con-stock]');
            const sinStock = producto.querySelector('[data-sin-stock]');
            if (conStock) {
                conStock.hidden = agotado;
                const boton = conStock.querySelector('button');
                if (boton && !agotado) boton.disabled = false;
            }
            if (sinStock) sinStock.hidden = !agotado;
        });

        // Filas del carrito: el texto del stock y el botón + (sin stock no se puede sumar)
        document.querySelectorAll('[data-product-id="' + productId + '"]').forEach((fila) => {
            const texto = fila.querySelector('.cart-item-stock');
            if (texto) texto.textContent = 'Stock: ' + stock;
            const mas = fila.querySelector('.cart-item-increment-container');
            if (mas) {
                mas.innerHTML = agotado
                    ? '<form><button class="cursor-not-allowed mx-2" type="button" disabled></button></form>'
                    : '<form action="/cart/increment/' + productId + '" method="POST" class="inline"><button class="cursor-pointer mx-2" type="submit">+</button></form>';
            }
        });
    };

    document.addEventListener('submit', async (evento) => {
        const form = evento.target;
        if (form.getAttribute('action') !== '/cart/add') return;

        evento.preventDefault(); // evita la recarga de la página
        const boton = form.querySelector('button');
        boton.disabled = true;

        try {
            const respuesta = await fetch('/cart/add', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Accept: 'application/json', // así el controller responde JSON en vez de redirigir
                },
                body: new URLSearchParams(new FormData(form)),
            });

            // Sin sesión, requireLogin redirige al login: lo mandamos ahí
            if (respuesta.redirected && respuesta.url.includes('/login')) {
                window.location.href = '/login';
                return;
            }

            const datos = await respuesta.json();
            if (!respuesta.ok) throw new Error(datos.error);

            mostrarMensaje(datos.message);

            // Contador del header (el WebSocket también lo actualiza)
            const contador = document.getElementById('cart-count');
            if (contador) contador.textContent = datos.count;

            // Stock nuevo en la tarjeta o página del producto (si se agotó, queda "Sin stock").
            // Los otros navegadores lo reciben por WebSocket.
            window.actualizarStock(form.closest('[data-producto]').getAttribute('data-producto'), datos.stock);
        } catch (error) {
            mostrarMensaje(error.message || 'No se pudo agregar el producto', true);
        }

        boton.disabled = false;
    });
})();
