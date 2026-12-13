// Nucleo puro de MercadoPago: verificacion de webhook, validacion de token,
// y el cruce "pago real vs venta declarada". Nada de esto toca una base de
// datos ni depende de ninguna aplicacion en particular.

export * from './mp-verify.js';
export * from './mp-token.js';
export * from './conciliacion.js';
