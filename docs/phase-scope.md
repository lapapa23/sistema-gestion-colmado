# Alcance de la version 1

Este documento fija que entra y que no entra en la entrega 0.1.0. Sirve para
evitar promesas ambiguas y para planificar fases posteriores.

## Incluido en v1

### Cuentas y acceso

- Creacion del negocio y del dueno en el primer arranque.
- Usuarios con rol dueno, gerente o cajero.
- Clave temporal y cambio obligatorio en el primer acceso.
- PIN opcional para desbloquear.
- Bloqueo por inactividad y por intentos fallidos.
- Auditoria de accesos y acciones.

### Punto de venta

- Busqueda por nombre, SKU o codigo de barras.
- Escaneo con camara (`@zxing/browser`) y con lector USB/Bluetooth (teclado).
- Carrito con cantidades, eliminacion y vaciado.
- Descuento porcentual con limite por rol.
- Pago en efectivo, transferencia, tarjeta o fiado.
- Calculo de devuelta y validacion de efectivo recibido.
- Ticket en pantalla con numero, metodo y total (sin impresion).
- Numeracion por caja/dispositivo.

### Inventario

- Alta, edicion, activacion/desactivacion y busqueda de productos.
- SKU, codigo de barras, categoria, unidad, costo, precio, stock y stock minimo.
- Ajustes de entrada/salida con motivo.
- Movimientos de stock por venta y por ajuste.
- Alertas de stock bajo.
- Categorias derivadas de los productos.

### Fiados

- Clientes con nombre, telefono, direccion y notas.
- Venta a credito con abono inicial opcional.
- Abonos en efectivo, transferencia o tarjeta.
- Estado de cuenta con cargos, abonos y balance.
- Validacion de sobrepago y de cliente obligatorio.

### Caja

- Apertura con fondo inicial.
- Una sesion abierta a la vez (ver limitacion de sync en
  `docs/offline-sync.md`).
- Entradas y retiros de efectivo con motivo.
- Movimientos automaticos por venta en efectivo y abono.
- Cierre con efectivo contado, diferencia y notas.
- Historial de cierres y detalle.

### Reportes y panel

- Ventas, tickets, promedio, costo, ganancia y descuentos por periodo.
- Desglose por efectivo, transferencia, tarjeta y fiado.
- Ventas por dia y productos mas vendidos.
- Stock bajo y cuentas por cobrar.
- Panel con resumen del dia, ultimas ventas y accesos rapidos.

### Plataforma

- PWA instalable con manifest, iconos y service worker.
- Modo claro, oscuro y sistema.
- Animaciones con respeto a `prefers-reduced-motion`.
- Diseno responsive para telefono, tableta y escritorio.
- Capacitor configurado para Android/iOS.
- Offline completo y sincronizacion opcional entre cajas.
- Exportacion de datos: no incluida (ver fuera de alcance).

## Fuera de v1 (fases 2–4)

Estas funciones **no estan implementadas** y no deben presentarse como parte de
la entrega:

- **NCF** (comprobantes fiscales).
- **ITBIS** y calculo de impuestos.
- **DGII** y cualquier integracion fiscal.
- **Impresion** de tickets en impresora termica o fiscal.
- **Exportacion a PDF o Excel**.
- **Anulaciones, devoluciones y notas de credito**.
- Facturacion electronica.
- Gestion de proveedores y ordenes de compra formales.
- Compras con recepcion, costos promedio y cuentas por pagar.
- Multi-sucursal con consolidacion.
- Etiquetas de codigo de barras.
- Balanzas, cajon de dinero, lectores seriales y otros perifericos.
- Pagos con tarjeta o pasarelas.
- Tienda en linea, pedidos, delivery o fidelizacion.
- Notificaciones por SMS/email/WhatsApp.
- Copias de seguridad desde la UI.
- Panel administrativo del servidor.
- Roles personalizados o permisos granulares por usuario.
- Auditoria inmutable del lado servidor (hoy es local + sync).

## Por que se excluyen

La v1 resuelve el ciclo diario del colmado: vender, controlar stock, fiar, cobrar,
cuadrar caja y ver como va el negocio. Agregar facturacion fiscal o impresion
obliga a certificaciones, formatos y hardware que cambian el riesgo y el costo
del proyecto. Se dejan para una fase con requisitos legales y pruebas dedicadas.

## Preparado para extender

- `Sale` ya guarda costo, ganancia, descuento y metodo de pago: sirve de base para
  reportes fiscales.
- `stockMovements` y `cashMovements` son append-only: se pueden auditar o
  exportar sin reescribir la logica.
- `shared/models/types.ts` centraliza los contratos.
- Los servicios de modulo estan separados de la UI; una API o una app nativa
  pueden reutilizarlos.
- Capacitor permite agregar plugins de impresora, camara o Bluetooth sin cambiar
  la logica de negocio.

## Criterio de aceptacion de v1

Se considera completa cuando:

1. Un negocio nuevo puede configurarse y vender sin internet.
2. Una venta en efectivo descuenta stock y entra a la caja.
3. Un fiado genera deuda y un abono la reduce sin sobrepasar.
4. El cierre de caja calcula esperado, contado y diferencia.
5. Los reportes coinciden con las ventas del periodo.
6. Los roles no pueden ejecutar acciones fuera de su permiso.
7. La app se instala como PWA y abre sin red.
8. `npm run typecheck`, `npm test` y `npm run build` pasan.
