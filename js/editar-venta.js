/**
 * editar-venta.js — Editar una venta ya confirmada (solo de la caja abierta).
 *
 * Cuando el cliente cambia de opinión después de cobrar ("agrégueme dos más",
 * "quíteme este"), se corrige la MISMA venta: mismo número de recibo, el total
 * nuevo reemplaza al anterior y todo el sistema (Caja, Reportes, Inicio,
 * Clientes) lo refleja porque lee ese total.
 *
 *   EditarVenta.abrirLista({ onCambio })  → lista de ventas del turno abierto.
 *   EditarVenta.abrir(venta, { onGuardado }) → editor de una venta.
 *   EditarVenta.cajaAbierta()             → caja abierta o null.
 *
 * Reglas: solo ventas no canceladas de la caja abierta; pide el código del
 * vendedor y deja registro (venta.ediciones); la venta no puede quedar vacía.
 */
const EditarVenta = (() => {
  let fondo = null;
  let tarjeta = null;

  const metodos = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', deposito: 'Depósito', pedidosya: 'Pedidos Ya' };

  function dinero(n) {
    return 'Q ' + (n || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function esc(texto) {
    const d = document.createElement('div');
    d.textContent = texto == null ? '' : String(texto);
    return d.innerHTML;
  }

  async function cajaAbierta() {
    // 'cerrada' es booleano: se filtra en memoria (igual que en Caja).
    const cajas = (await DB.obtenerTodos(DB.STORES.CAJAS)).filter((c) => !c.cerrada);
    if (!cajas.length) return null;
    cajas.sort((a, b) => b.fechaApertura - a.fechaApertura);
    return cajas[0];
  }

  function asegurarModal() {
    if (fondo) return;
    fondo = document.createElement('div');
    fondo.className = 'fondo-modal oculto';
    fondo.id = 'fondo-editar-venta';
    fondo.innerHTML = '<div class="tarjeta-modal tarjeta-editar-venta" role="dialog" aria-modal="true"></div>';
    document.body.appendChild(fondo);
    tarjeta = fondo.firstElementChild;
    fondo.addEventListener('click', (e) => { if (e.target === fondo) cerrar(); });
  }

  function cerrar() {
    if (fondo) fondo.classList.add('oculto');
  }

  function mostrar(html) {
    asegurarModal();
    tarjeta.innerHTML = `<button type="button" class="boton-cerrar-modal-x" data-ev="cerrar" aria-label="Cerrar">✕</button>${html}`;
    tarjeta.querySelector('[data-ev="cerrar"]').addEventListener('click', cerrar);
    fondo.classList.remove('oculto');
    tarjeta.scrollTop = 0;
  }

  // ---------- Lista de ventas del turno ----------

  async function abrirLista(opciones = {}) {
    const caja = await cajaAbierta();
    if (!caja) {
      window.alert('No hay una caja abierta. Solo se pueden editar ventas de la caja abierta.');
      return;
    }
    const usuarios = new Map((await DB.obtenerTodos(DB.STORES.USUARIOS)).map((u) => [u.id, u.nombre]));
    const ventas = (await DB.obtenerTodos(DB.STORES.VENTAS))
      .filter((v) => v.cajaId === caja.id)
      .sort((a, b) => b.fecha - a.fecha);

    const filas = ventas.map((v) => {
      const hora = new Date(v.fecha).toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' });
      const marcas = (v.editada ? ' <span class="etiqueta-venta-editada">Editada</span>' : '')
        + (v.cancelada ? ' <span class="etiqueta-venta-cancelada">Cancelada</span>' : '');
      return `
        <div class="editar-lista-fila${v.cancelada ? ' fila-venta-cancelada' : ''}">
          <div class="editar-lista-fila__info">
            <strong>Recibo N° ${esc(v.numeroRecibo)}</strong>${marcas}
            <span>${hora} · ${esc(metodos[v.metodoPago] || '—')} · ${esc(usuarios.get(v.usuarioId) || '')}</span>
          </div>
          <strong class="editar-lista-fila__total">${dinero(v.total)}</strong>
          ${v.cancelada ? '' : `<button type="button" class="boton boton-primario editar-lista-fila__boton" data-id="${v.id}">✏️ Editar</button>`}
        </div>`;
    }).join('');

    mostrar(`
      <h3>Editar una venta</h3>
      <p class="editar-ayuda">Ventas de la caja abierta. Elige la que el cliente quiere cambiar.</p>
      <div class="editar-lista">${filas || '<p class="editar-ayuda">Todavía no hay ventas en este turno.</p>'}</div>
      <div class="modal-acciones"><button type="button" class="boton boton-secundario" data-ev="cerrar2">Cerrar</button></div>
    `);
    tarjeta.querySelector('[data-ev="cerrar2"]').addEventListener('click', cerrar);
    tarjeta.querySelectorAll('.editar-lista-fila__boton').forEach((b) => {
      b.addEventListener('click', () => {
        const venta = ventas.find((v) => v.id === parseInt(b.dataset.id, 10));
        if (venta) abrir(venta, { onGuardado: opciones.onCambio, volverALista: () => abrirLista(opciones) });
      });
    });
  }

  // ---------- Editor ----------

  async function abrir(ventaInicial, opciones = {}) {
    const caja = await cajaAbierta();
    if (!caja || ventaInicial.cajaId !== caja.id) {
      window.alert('Solo se pueden editar ventas de la caja abierta.');
      return;
    }
    if (ventaInicial.cancelada) {
      window.alert('Esta venta está cancelada y no se puede editar.');
      return;
    }

    const detalle = await DB.obtenerPorIndice(DB.STORES.DETALLE_VENTA, 'ventaId', ventaInicial.id);
    let lineas = detalle.map((d) => ({
      productoId: d.productoId,
      nombre: d.nombreProducto,
      precio: d.precioUnitario,
      cantidad: d.cantidad,
      extra: d.extra || 0,
      nota: d.nota || '',
    }));
    const productos = (await DB.obtenerTodos(DB.STORES.PRODUCTOS))
      .filter((p) => p.activo !== false)
      .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'));
    const envio = ventaInicial.costoEnvio || 0;
    const totalAnterior = ventaInicial.total || 0;

    const subtotal = () => lineas.reduce((a, l) => a + (l.precio + l.extra) * l.cantidad, 0);
    const totalNuevo = () => subtotal() + envio;

    function pintar(mensaje) {
      const total = totalNuevo();
      const dif = Math.round((total - totalAnterior) * 100) / 100;
      let aviso = '';
      if (dif !== 0) {
        if (ventaInicial.metodoPago === 'efectivo') {
          aviso = dif > 0
            ? `Cobrar ${dinero(dif)} más al cliente.`
            : `Devolver ${dinero(-dif)} al cliente.`;
        } else {
          aviso = dif > 0
            ? `El total sube ${dinero(dif)} (${esc(metodos[ventaInicial.metodoPago] || 'pago')}).`
            : `El total baja ${dinero(-dif)} (${esc(metodos[ventaInicial.metodoPago] || 'pago')}).`;
        }
      }
      const filas = lineas.map((l, i) => `
        <div class="editar-linea">
          <div class="editar-linea__info">
            <strong>${esc(l.nombre)}</strong>
            <span>${dinero(l.precio + l.extra)} c/u${l.nota ? ' · ' + esc(l.nota) : ''}</span>
          </div>
          <div class="editar-linea__cantidad">
            <button type="button" class="editar-paso" data-menos="${i}" aria-label="Quitar uno">−</button>
            <span>${l.cantidad}</span>
            <button type="button" class="editar-paso" data-mas="${i}" aria-label="Agregar uno">+</button>
          </div>
          <strong class="editar-linea__subtotal">${dinero((l.precio + l.extra) * l.cantidad)}</strong>
          <button type="button" class="editar-quitar" data-quitar="${i}" aria-label="Quitar producto">🗑️</button>
        </div>`).join('');
      const opcionesProductos = productos.map((p) => `<option value="${p.id}">${esc(p.nombre)} — ${dinero(p.precio)}</option>`).join('');

      mostrar(`
        <h3>Editar venta N° ${esc(ventaInicial.numeroRecibo)}</h3>
        <p class="editar-ayuda">${esc(metodos[ventaInicial.metodoPago] || '')} · Total registrado: ${dinero(totalAnterior)}</p>
        ${mensaje ? `<div class="mensaje-error visible">${esc(mensaje)}</div>` : ''}
        <div class="editar-lineas">${filas || '<p class="editar-ayuda">Sin productos. Agrega al menos uno.</p>'}</div>
        <div class="editar-agregar">
          <select id="editar-producto" aria-label="Producto a agregar"><option value="">+ Agregar un producto…</option>${opcionesProductos}</select>
          <button type="button" class="boton boton-primario" data-ev="agregar">Agregar</button>
        </div>
        ${envio ? `<div class="editar-fila-total"><span>Envío</span><span>${dinero(envio)}</span></div>` : ''}
        <div class="editar-fila-total editar-fila-total--grande"><span>Total nuevo</span><span>${dinero(total)}</span></div>
        ${aviso ? `<div class="editar-diferencia">${aviso}</div>` : ''}
        <div class="modal-acciones">
          <button type="button" class="boton boton-secundario" data-ev="cancelar">Cancelar</button>
          <button type="button" class="boton boton-primario" data-ev="guardar">Guardar cambios</button>
        </div>
      `);
      enlazar();
    }

    function enlazar() {
      tarjeta.querySelectorAll('[data-mas]').forEach((b) => b.addEventListener('click', () => { lineas[+b.dataset.mas].cantidad++; pintar(); }));
      tarjeta.querySelectorAll('[data-menos]').forEach((b) => b.addEventListener('click', () => {
        const l = lineas[+b.dataset.menos];
        if (l.cantidad > 1) l.cantidad--;
        else lineas.splice(+b.dataset.menos, 1);
        pintar();
      }));
      tarjeta.querySelectorAll('[data-quitar]').forEach((b) => b.addEventListener('click', () => { lineas.splice(+b.dataset.quitar, 1); pintar(); }));
      tarjeta.querySelector('[data-ev="agregar"]').addEventListener('click', () => {
        const id = parseInt(tarjeta.querySelector('#editar-producto').value, 10);
        const p = productos.find((x) => x.id === id);
        if (!p) return;
        const igual = lineas.find((l) => l.productoId === p.id && l.extra === 0 && !l.nota && l.precio === p.precio);
        if (igual) igual.cantidad++;
        else lineas.push({ productoId: p.id, nombre: p.nombre, precio: p.precio, cantidad: 1, extra: 0, nota: '' });
        pintar();
      });
      tarjeta.querySelector('[data-ev="cancelar"]').addEventListener('click', () => {
        if (opciones.volverALista) opciones.volverALista(); else cerrar();
      });
      tarjeta.querySelector('[data-ev="guardar"]').addEventListener('click', guardar);
    }

    let guardando = false;
    async function guardar() {
      if (guardando) return;
      if (lineas.length === 0) {
        pintar('La venta no puede quedar sin productos. Si el cliente ya no quiere nada, cancela la venta desde Reportes.');
        return;
      }
      guardando = true;
      try {
        const responsable = await Pin.pedir('Editar venta');
        if (!responsable) return;

        // Se vuelve a leer la venta y la caja: pudo cancelarse o cerrarse mientras se editaba.
        const actual = await DB.obtenerPorId(DB.STORES.VENTAS, ventaInicial.id);
        const cajaActual = await cajaAbierta();
        if (!actual || actual.cancelada || !cajaActual || actual.cajaId !== cajaActual.id) {
          window.alert('Esta venta ya no se puede editar (se canceló o la caja se cerró).');
          cerrar();
          return;
        }

        const total = totalNuevo();
        const ahora = Date.now();
        const ventaEditada = {
          ...actual,
          total,
          editada: true,
          fechaEdicion: ahora,
          editadaPor: responsable.nombre,
          ediciones: [
            ...(actual.ediciones || []),
            { fecha: ahora, por: responsable.nombre, usuarioId: responsable.id, totalAnterior: actual.total || 0, totalNuevo: total },
          ],
        };
        const detalleNuevo = lineas.map((l) => ({
          productoId: l.productoId,
          nombreProducto: l.nombre,
          precioUnitario: l.precio,
          cantidad: l.cantidad,
          extra: l.extra,
          nota: l.nota,
          subtotal: (l.precio + l.extra) * l.cantidad,
        }));
        await DB.guardarVentaEditada(ventaEditada, detalleNuevo);

        if (opciones.onGuardado) {
          try { await opciones.onGuardado(ventaEditada); } catch (e) { /* la vista se actualiza al recargar */ }
        }
        exito(ventaEditada, responsable);
      } catch (err) {
        pintar('No se pudo guardar el cambio. Intenta de nuevo.');
      } finally {
        guardando = false;
      }
    }

    function exito(venta, responsable) {
      const puedeImprimir = typeof ImpresoraBLE !== 'undefined' && ImpresoraBLE.disponible();
      mostrar(`
        <h3>✅ Venta actualizada</h3>
        <p class="editar-ayuda">Recibo N° ${esc(venta.numeroRecibo)} · Nuevo total: <strong>${dinero(venta.total)}</strong><br>Cambio registrado con el código de ${esc(responsable.nombre)}.</p>
        <div class="modal-acciones">
          ${puedeImprimir ? '<button type="button" class="boton boton-secundario" data-ev="imprimir">🖨️ Imprimir recibo corregido</button>' : ''}
          <button type="button" class="boton boton-primario" data-ev="listo">Listo</button>
        </div>
      `);
      tarjeta.querySelector('[data-ev="listo"]').addEventListener('click', cerrar);
      const bi = tarjeta.querySelector('[data-ev="imprimir"]');
      if (bi) {
        bi.addEventListener('click', async () => {
          const texto = bi.textContent;
          bi.disabled = true;
          bi.textContent = 'Imprimiendo...';
          try {
            // Se pasa la promesa para que la conexión Bluetooth empiece dentro del toque.
            await ImpresoraBLE.imprimir(datosRecibo(venta));
          } catch (error) {
            if (error.name !== 'NotFoundError') window.alert(`No se pudo imprimir: ${error.message}`);
          } finally {
            bi.disabled = false;
            bi.textContent = texto;
          }
        });
      }
    }

    pintar();
  }

  async function datosRecibo(venta) {
    let telefonoNegocio = '';
    let direccionNegocio = '';
    try {
      const ajustes = await DB.obtenerPorId(DB.STORES.AJUSTES, 1);
      telefonoNegocio = (ajustes && ajustes.telefonoNegocio) || '';
      direccionNegocio = (ajustes && ajustes.direccionNegocio) || '';
    } catch (err) { /* sin ajustes */ }
    const usuario = await DB.obtenerPorId(DB.STORES.USUARIOS, venta.usuarioId);
    const detalle = await DB.obtenerPorIndice(DB.STORES.DETALLE_VENTA, 'ventaId', venta.id);
    return {
      numeroRecibo: venta.numeroRecibo,
      fecha: venta.fecha,
      cajero: usuario ? usuario.nombre : '',
      metodoPago: venta.metodoPago,
      lineas: detalle.map((d) => ({ nombre: d.nombreProducto, precio: d.precioUnitario, cantidad: d.cantidad, extra: d.extra || 0, nota: d.nota || '' })),
      costoEnvio: venta.costoEnvio || 0,
      total: venta.total,
      esDomicilio: venta.esDomicilio,
      esPedidosYa: !!venta.esPedidosYa,
      telefonoNegocio,
      direccionNegocio,
      clienteNombre: venta.clienteNombre || '',
      clienteTelefono: venta.clienteTelefono || '',
      clienteDireccion: venta.clienteDireccion || '',
      telefonoAlterno: venta.telefonoAlterno || '',
      notasEntrega: venta.notasEntrega || '',
    };
  }

  return { abrir, abrirLista, cajaAbierta };
})();
