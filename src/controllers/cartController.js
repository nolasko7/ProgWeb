const productsService = require('../services/productService');
const cartService = require('../services/cartService');
const { contadorCarrito } = require('../models/cartModel');
const { stockDown } = require('../models/productModel');
const { enviarASesion } = require('../websocket');
const { avisarStock } = require('../services/stockEnVivo');

// Arma y envía el estado completo del carrito por WS, solo a las pestañas de esta sesión
// (el carrito es de cada persona: antes se mandaba a todos y otro navegador veía un carrito ajeno)
function broadcastCart(req) {
    const session = req.session;
    const carrito = cartService.getCart(session);
    const items = carrito.map(item => {
        const obj = productsService.getProductById(item.productId);
        if (!obj) return null;
        return {
            id: obj.id,
            name: obj.name,
            image: obj.images_main || obj.image || '/images/images.jpg',
            stock: obj.stock,
            cantidad: item.quantity,
            precio: obj.price,
            subtotal: item.quantity * obj.price
        };
    }).filter(Boolean);
    const total = items.reduce((s, i) => s + i.subtotal, 0);
    const count = contadorCarrito(session.carrito);

    enviarASesion(req.sessionID, { type: 'cart-update', count });
    enviarASesion(req.sessionID, { type: 'cart-sync', items, total, count });
}

function addToCart(req, res) {
    const productId = Number(req.body.productId);
    const producto = productsService.getProductById(productId);

    // Si la petición la hizo public/js/carrito.js (fetch con "Accept: application/json"),
    // respondemos JSON y la página no se recarga. Si es el formulario común, redirect como siempre.
    const quiereJson = req.accepts(['html', 'json']) === 'json';

    if (!producto) {
        return quiereJson
            ? res.status(404).json({ error: 'Producto no encontrado' })
            : res.status(404).send('Producto no encontrado');
    }

    const { message } = cartService.addProduct(req.session, productId, producto.name);

    stockDown(productId);

    broadcastCart(req);
    avisarStock(productId); // todos los navegadores ven el stock nuevo

    if (quiereJson) {
        return res.json({
            message,
            count: contadorCarrito(req.session.carrito),
            stock: productsService.getProductById(productId).stock
        });
    }

    req.session.flash = message;
    res.redirect(req.get('Referer'));
}

function cargarCarrito(req, res) {
    const carrito = cartService.getCart(req.session);

    const elementosCarrito = carrito
        .map(item => {
            const objeto = productsService.getProductById(item.productId);

            if (!objeto) {
                return null;
            }

            return {
                cantidad: Number(item.quantity || 0),
                objeto,
                total: Number(item.quantity || 0) * Number(objeto.price)
            };
        })
        .filter(Boolean);

    const totalCarrito = elementosCarrito.reduce((sum, item) => sum + item.total, 0);
    const contador = contadorCarrito(req.session.carrito);

    res.render('pages/cart', {
        titulo: 'Carrito',
        elementosCarrito,
        totalCarrito,
        contador
    });
}

function incrementarCantidad(req, res) {
    const productId = Number(req.params.id);
    cartService.incrementQuantity(req.session, productId);
    broadcastCart(req);
    avisarStock(productId);
    res.redirect('/cart/list');
}

function decrementarCantidad(req, res) {
    const productId = Number(req.params.id);
    cartService.decrementQuantity(req.session, productId);
    broadcastCart(req);
    avisarStock(productId);
    res.redirect('/cart/list');
}

function quitarProducto(req, res) {
    const productId = Number(req.params.id);
    cartService.removeProduct(req.session, productId);
    broadcastCart(req);
    avisarStock(productId);
    res.redirect('/cart/list');
}

module.exports = { addToCart, cargarCarrito, incrementarCantidad, decrementarCantidad, quitarProducto };