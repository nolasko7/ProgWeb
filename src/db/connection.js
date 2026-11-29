// src/database/index.js
const Database = require("better-sqlite3");
const path = require("path");
const { registrarConsulta } = require("../middlewares/trazas");

// verbose: better-sqlite3 llama a esta función con cada consulta que ejecuta.
// La usamos para mostrar el SQL real en el "modo en vivo" de la presentación.
const db = new Database(path.join(__dirname, "..", "..", "database.db"), { verbose: registrarConsulta });

db.pragma("foreign_keys = ON");

module.exports = db;
