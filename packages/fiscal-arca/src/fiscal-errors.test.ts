import { describe, expect, it } from 'vitest';
import { mapFiscalError, mapFiscalMessages, shouldRetryRejectedAfipResponse } from './fiscal-errors.js';
import { parseFECAESolicitarResponse } from './wsfe-protocol.js';

const POS_NOT_ENABLED_MSG = 'El punto de venta no se encuentra habilitado para el servicio de facturacion electronica';

describe('fiscal-errors', () => {
  describe('clasificacion por codigo WSFEv1 (fuente de verdad)', () => {
    it('maps 10005 punto de venta no habilitado as non-retriable even if the message mentions "servicio"', () => {
      const mapped = mapFiscalError({ code: '10005', message: POS_NOT_ENABLED_MSG });

      expect(mapped.category).toBe('point_of_sale');
      expect(mapped.title).toBe('Punto de venta no habilitado');
      expect(mapped.retriable).toBe(false);
      expect(mapped.action).toMatch(/da de alta el punto de venta/i);
    });

    it('maps 11002 (FECompUltimoAutorizado) punto de venta no habilitado as non-retriable', () => {
      const mapped = mapFiscalError({ code: 11002, message: 'Debe ser un punto de venta habilitado en este WS' });

      expect(mapped.category).toBe('point_of_sale');
      expect(mapped.retriable).toBe(false);
    });

    it('maps 602 sin datos as a point-of-sale configuration problem, non-retriable', () => {
      const mapped = mapFiscalError({ code: '602', message: 'No existen datos en nuestros registros' });

      expect(mapped.category).toBe('point_of_sale');
      expect(mapped.retriable).toBe(false);
    });

    it('maps ARCA internal errors 500/501/502 as retriable service outages', () => {
      for (const code of ['500', '501', '502']) {
        const mapped = mapFiscalError({ code, message: 'Error interno de aplicacion' });
        expect(mapped.category).toBe('service_unavailable');
        expect(mapped.retriable).toBe(true);
      }
    });

    it('maps 600/601 token problems as delegation issues, non-retriable', () => {
      expect(mapFiscalError({ code: '600', message: 'No se corresponden token y firma' })).toMatchObject({
        category: 'delegation',
        retriable: false,
      });
      expect(mapFiscalError({ code: '601', message: 'CUIT representada no incluida en token' })).toMatchObject({
        category: 'delegation',
        retriable: false,
      });
    });

    it('maps 10016 numbering desync as the only retriable business rejection', () => {
      const mapped = mapFiscalError({ code: '10016', message: 'El numero o fecha del comprobante no se corresponde con el proximo a autorizar' });

      expect(mapped.category).toBe('numbering');
      expect(mapped.retriable).toBe(true);
    });

    it('maps 10013 factura A sin CUIT receptor to an actionable recipient error', () => {
      const mapped = mapFiscalError({ code: '10013', message: 'Para comprobantes clase A el campo DocTipo debe ser 80' });

      expect(mapped.category).toBe('recipient');
      expect(mapped.retriable).toBe(false);
      expect(mapped.action).toMatch(/CUIT del cliente/);
    });

    it('maps RG 5616 codes 10242 and 10246 to the receiver VAT condition error', () => {
      for (const code of ['10242', '10246']) {
        const mapped = mapFiscalError({ code, message: 'El campo Condicion IVA receptor es obligatorio' });
        expect(mapped.category).toBe('rg_5616');
        expect(mapped.retriable).toBe(false);
        expect(mapped.message).toMatch(/RG 5616/);
      }
    });
  });

  describe('regla de oro: default NO reintentable', () => {
    it('does not mark an unknown ARCA code as retriable even if the message contains "servicio"', () => {
      const mapped = mapFiscalError({ code: '10999', message: 'La CUIT no se encuentra habilitada para el servicio solicitado' });

      expect(mapped.retriable).toBe(false);
      expect(mapped.category).toBe('unknown');
    });

    it('does not mark a business message without code as retriable because of the word "servicio"', () => {
      const mapped = mapFiscalError('El contribuyente no esta adherido al servicio de comprobantes en linea');

      expect(mapped.retriable).toBe(false);
    });

    it('maps unknown rejections to a non-retriable generic error keeping the raw ARCA message', () => {
      const mapped = mapFiscalError({ code: '10151', message: 'Validacion no contemplada' });

      expect(mapped.retriable).toBe(false);
      expect(mapped.message).toBe('Validacion no contemplada');
    });
  });

  describe('fallback por texto (errores locales, sin codigo ARCA)', () => {
    it('maps invalid CUIT to an actionable message', () => {
      const mapped = mapFiscalError('CUIT fiscal invalido o no configurado');

      expect(mapped.category).toBe('invalid_cuit');
      expect(mapped.title).toBe('CUIT invalido');
      expect(mapped.retriable).toBe(false);
      expect(mapped.action).toMatch(/sin guiones/);
    });

    it('maps expired certificate errors', () => {
      const mapped = mapFiscalError('certificate has expired notAfter=Jul 30 2026');

      expect(mapped.category).toBe('certificate');
      expect(mapped.title).toBe('Certificado vencido');
      expect(mapped.action).toMatch(/certificado nuevo/);
    });

    it('maps point of sale text without code as non-retriable', () => {
      const mapped = mapFiscalError(POS_NOT_ENABLED_MSG);

      expect(mapped.category).toBe('point_of_sale');
      expect(mapped.retriable).toBe(false);
    });

    it('maps the WSAA ns1:cms fault (TA vigente) by code as a retriable wait-and-retry, not a config problem', () => {
      const err = Object.assign(
        new Error('WSAA error: El CEE ya posee un TA valido para el acceso al WSN solicitado'),
        { statusCode: 409, code: 'WSAA_TA_ALREADY_VALID' },
      );
      const mapped = mapFiscalError(err);

      expect(mapped.category).toBe('service_unavailable');
      expect(mapped.retriable).toBe(true);
      expect(mapped.code).toBe('WSAA_TA_ALREADY_VALID');
      expect(mapped.message).toMatch(/12 horas/);
      expect(mapped.action).toMatch(/esperá/i);
    });

    it('maps the TA vigente fault by text alone (when the code got lost in another layer)', () => {
      for (const message of [
        'WSAA error: El CEE ya posee un TA valido para el acceso al WSN solicitado',
        'ARCA informo que ya existe un TA valido para este servicio; reintentar cuando venza el TA vigente o reiniciar con cache persistente.',
      ]) {
        const mapped = mapFiscalError(message);
        expect(mapped.category).toBe('service_unavailable');
        expect(mapped.retriable).toBe(true);
      }
    });

    it('does NOT confuse an openssl cms signing failure with the TA vigente fault', () => {
      const mapped = mapFiscalError(new Error('openssl cms failed: unable to load certificate'));

      expect(mapped.category).toBe('certificate');
      expect(mapped.retriable).toBe(false);
    });

    it('maps missing provider-delegated credentials to a support problem, not a merchant delegation problem', () => {
      const mapped = mapFiscalError(
        new Error('Credenciales fiscales delegadas incompletas para ambiente production'),
      );

      expect(mapped.category).toBe('certificate');
      expect(mapped.retriable).toBe(false);
      expect(mapped.action).toMatch(/soporte/i);
      expect(mapped.title).not.toMatch(/delegaci/i);
    });

    it('maps a merchant with no certificate and no delegation to unfinished activation, not to a server-side problem', () => {
      const mapped = mapFiscalError(new Error('Credenciales fiscales incompletas'));

      expect(mapped.category).toBe('certificate');
      expect(mapped.retriable).toBe(false);
      expect(mapped.title).toBe('Falta completar la activación fiscal');
      expect(mapped.action).not.toMatch(/soporte/i);
      expect(mapped.action).toMatch(/facturacion/i);
    });

    it('maps transport failures (timeout / HTTP 5xx) as retriable service outages', () => {
      for (const message of ['AFIP WSFE HTTP 503', 'The operation was aborted', 'fetch failed', 'connect ECONNREFUSED']) {
        const mapped = mapFiscalError(new Error(message));
        expect(mapped.category).toBe('service_unavailable');
        expect(mapped.retriable).toBe(true);
        expect(mapped.action).toMatch(/reintentar automaticamente/);
      }
    });
  });


  // Regresion: ARCA rechazo un comprobante porque su fecha era anterior a la
  // del ultimo autorizado, y el panel le dijo al comerciante "ARCA no
  // encuentra la autorizacion para que el sistema facture por este CUIT". La
  // delegacion estaba PERFECTA: dos minutos antes y dos minutos despues emitio
  // con CAE.
  //
  // La causa: la rama de delegacion matchea normalized.includes('autoriz'), y
  // el mensaje de ARCA para el 10016 dice "no se corresponde con el proximo a
  // AUTORIZar". Un includes demasiado ancho se comio a la numeracion y mando
  // al comerciante a arreglar un tramite de ARCA que no estaba roto.
  describe('numeracion no se confunde con delegacion (regresion)', () => {
    const numeracion = [
      'El numero o fecha del comprobante no se corresponde con el proximo a autorizar. Consultar metodo FECompUltimoAutorizado',
      'El número o fecha del comprobante no se corresponde con el próximo a autorizar',
      'La fecha del comprobante no puede ser anterior a la del ultimo comprobante autorizado',
    ];

    for (const mensaje of numeracion) {
      it(`clasifica como numeracion, no delegacion: ${mensaje.slice(0, 45)}...`, () => {
        const r = mapFiscalError(mensaje);
        expect(r.category).toBe('numbering');
        expect(r.message).not.toContain('no encuentra la autorizacion');
      });
    }

    it('sigue reconociendo una delegacion de verdad', () => {
      const r = mapFiscalError('El CUIT representado no tiene delegacion vigente para el servicio wsfe');
      expect(r.category).toBe('delegation');
    });
  });

  describe('shouldRetryRejectedAfipResponse', () => {
    it('does NOT retry the rejection "punto de venta no habilitado para el servicio" (queda rechazado, no pending_retry)', () => {
      const messages = [{ code: '10005', message: POS_NOT_ENABLED_MSG }];

      expect(shouldRetryRejectedAfipResponse(messages)).toBe(false);
    });

    it('does not retry when a retriable error comes mixed with a configuration rejection', () => {
      const messages = [
        { code: '500', message: 'Error interno de aplicacion' },
        { code: '10005', message: POS_NOT_ENABLED_MSG },
      ];

      expect(shouldRetryRejectedAfipResponse(messages)).toBe(false);
    });

    it('retries numbering desync (10016)', () => {
      const messages = [{ code: '10016', message: 'El numero o fecha del comprobante no se corresponde con el proximo a autorizar' }];

      expect(shouldRetryRejectedAfipResponse(messages)).toBe(true);
    });

    it('does not retry an empty rejection', () => {
      expect(shouldRetryRejectedAfipResponse([])).toBe(false);
    });

    it('keeps a real WSFE rejection for pos-not-enabled as rejected end to end', () => {
      const xml = `
        <FECAESolicitarResponse>
          <FECAESolicitarResult>
            <FeCabResp><Resultado>R</Resultado></FeCabResp>
            <Errors>
              <Err><Code>10005</Code><Msg>${POS_NOT_ENABLED_MSG}</Msg></Err>
            </Errors>
          </FECAESolicitarResult>
        </FECAESolicitarResponse>
      `;

      const parsed = parseFECAESolicitarResponse(xml);
      const isAuthorized = parsed.result === 'A' && !!parsed.cae;
      const status = isAuthorized
        ? 'authorized'
        : shouldRetryRejectedAfipResponse(parsed.errors) ? 'pending_retry' : 'rejected';

      expect(status).toBe('rejected');
    });
  });
});

// Cuando la aplicacion decide NO reintentar, el motivo va guardado como un
// error mas del comprobante y la pantalla de facturacion lo humaniza con esta
// tabla. Sin un codigo propio, el texto caia en el fallback por palabras:
// "punto de venta" dentro del mensaje del guard de duplicados lo hacia decir
// "Punto de venta no habilitado", que es mentira y manda al comerciante a
// tocar lo que no es.
describe('frenos propios de la aplicacion: el motivo no se disfraza de otro error', () => {
  it('la fecha vencida no se confunde con un problema de numeracion ni de punto de venta', () => {
    const humano = mapFiscalError({
      code: 'LOCAL_DATE_OUT_OF_WINDOW',
      message: 'El comprobante corresponde al 31/08/2026 y ARCA ya no acepta esa fecha.',
    });

    expect(humano.category).toBe('date_window');
    expect(humano.retriable).toBe(false);
    expect(humano.title).not.toMatch(/punto de venta/i);
    expect(humano.action).toMatch(/contador|cerr/i);
  });

  it('el numero ya usado manda a mirar ARCA, no a tocar la configuracion', () => {
    const humano = mapFiscalError({
      code: 'LOCAL_NUMBER_ALREADY_USED',
      message: 'ARCA ya tiene autorizado el comprobante 195 en el punto de venta 2.',
    });

    expect(humano.category).toBe('duplicate_risk');
    expect(humano.retriable).toBe(false);
    expect(humano.title).not.toMatch(/punto de venta no habilitado/i);
    expect(humano.action).toMatch(/ARCA/);
  });
});

describe('textos configurables: brandName, settingsLocation y billingScreen', () => {
  const raw = { code: '600', message: 'No se corresponden token y firma' };

  it('sin opciones, usa un texto neutro ("el sistema") y concuerda el articulo', () => {
    const humano = mapFiscalError(raw);

    expect(humano.title).toBe('ARCA no acepta la autorizacion del sistema');
    expect(humano.action).toMatch(/la delegacion al sistema/);
    expect(humano.action).toMatch(/la configuracion de facturacion ARCA/);
    expect(JSON.stringify(humano)).not.toMatch(/\{(brand|Brand|settings|billing)\}/);
  });

  it('con brandName (string), reemplaza la marca en title/message/action', () => {
    const humano = mapFiscalError(raw, 'Acme Facturas');

    expect(humano.title).toBe('ARCA no acepta la autorizacion de Acme Facturas');
    expect(humano.action).toMatch(/Acme Facturas/);
    expect(humano.action).not.toMatch(/el sistema/);
  });

  it('con settingsLocation, reemplaza donde se configura la facturacion', () => {
    const humano = mapFiscalError(raw, { brandName: 'Acme', settingsLocation: 'Ajustes > Fiscal' });

    expect(humano.action).toMatch(/Ajustes > Fiscal/);
    expect(humano.action).not.toMatch(/configuracion de facturacion ARCA/);
  });

  it('con billingScreen, reemplaza la pantalla de reintento', () => {
    const humano = mapFiscalError({ code: '500', message: 'Error interno' }, { brandName: 'Acme', billingScreen: 'Comprobantes' });

    expect(humano.action).toMatch(/Acme va a reintentar/);
    expect(humano.action).toMatch(/desde Comprobantes/);
  });

  it('mapFiscalMessages propaga las opciones a cada mensaje del lote', () => {
    const mensajes = mapFiscalMessages(
      [{ code: '10016', message: 'no se corresponde con el proximo a autorizar' }],
      'Acme',
    );

    expect(mensajes[0].action).toMatch(/Acme/);
  });
});
