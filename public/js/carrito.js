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

            // Stock que se muestra en la tarjeta o en la página del producto
            const producto = form.closest('[data-producto]');
            const stock = producto && producto.querySelector('[data-stock]');
            if (stock) stock.textContent = datos.stock;

            if (datos.stock <= 0) {
                // Se agotó: el botón queda gris y deshabilitado, igual que "Sin stock" en la vista
                boton.textContent = 'Sin stock';
                boton.classList.remove('bg-emerald-500', 'hover:bg-emerald-600', 'bg-gray-600', 'hover:bg-gray-700', 'text-white', 'cursor-pointer');
                boton.classList.add('bg-gray-300', 'text-gray-600', 'cursor-not-allowed');
                if (stock) stock.parentElement.classList.replace('text-gray-700', 'text-red-500');
                return;
            }
        } catch (error) {
            mostrarMensaje(error.message || 'No se pudo agregar el producto', true);
        }

        boton.disabled = false;
    });
})();
