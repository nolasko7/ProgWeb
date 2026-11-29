const express = require('express');
const os = require('os');
const { PORT } = require('../../config/env');
const { ACTIVO } = require('../../middlewares/trazas');

const router = express.Router();

// GET /api/presentacion/red
// Direcciones de esta compu en la red local (ej: http://192.168.0.15:3000).
// La presentación arma un QR con esto para entrar a la tienda desde el celular.
router.get('/red', (req, res) => {
    if (!ACTIVO) {
        return res.status(404).json({ error: 'Solo disponible en desarrollo' });
    }

    const urls = Object.values(os.networkInterfaces())
        .flat()
        .filter((red) => red && red.family === 'IPv4' && !red.internal)
        .map((red) => red.address)
        .filter((ip) => !ip.startsWith('169.254.')) // direcciones "link-local" (sin red real)
        // la de VirtualBox (192.168.56.x) suele no servir para el celular: va al final
        .sort((a, b) => Number(a.startsWith('192.168.56.')) - Number(b.startsWith('192.168.56.')))
        .map((ip) => `http://${ip}:${PORT}`);

    res.json({ urls });
});

module.exports = router;
