// Stock en tiempo real: cada vez que cambia el stock de un producto, se avisa por WebSocket
// a TODOS los navegadores conectados (el stock es público), así las tarjetas, la página del
// producto y el carrito muestran el número actualizado sin recargar (ver public/js/carrito.js).
const productsModel = require('../models/productModel');
const { broadcast } = require('../websocket');

/**
 * @param {number} productId
 * @param {number} [stock] - si no se pasa, se lee de la base (por ejemplo 0 al eliminar el producto)
 */
function avisarStock(productId, stock) {
    if (stock === undefined) {
        const producto = productsModel.getProductoPorId(productId);
        stock = producto ? producto.stock : 0;
    }
    broadcast({ type: 'stock-update', productId: Number(productId), stock });
}

module.exports = { avisarStock };
