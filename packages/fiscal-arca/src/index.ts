// Protocolo ARCA/AFIP (WSFE) puro: nada de esto toca una base de datos ni sabe
// de ninguna aplicacion en particular. Lo que SI depende de un comercio
// concreto (credenciales, el "que se esta facturando") vive fuera de este
// paquete, en cada proyecto que lo use, implementando los puertos que
// describen los tipos de este modulo.

export * from './wsfe-protocol.js';
export * from './fiscal-errors.js';
export * from './fecha-comprobante.js';
export * from './reintento-correctivo.js';
export * from './aviso-al-cajero.js';
export * from './arca-qr.js';
