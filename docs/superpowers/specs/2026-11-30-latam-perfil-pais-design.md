# RestroWizard para LATAM: perfil de país por restaurante

Fecha: 2026-11-30 · Estado: borrador para aprobación

## Intención y por qué

En conversaciones con expertos de otros países de LATAM el problema es el mismo
que en Colombia: los dueños de restaurantes independientes necesitan mejorar el
management (saber su prime cost y su P&L, costear sus recetas y decidir con
cifras). Integrar sus herramientas (POS, facturación, pagos) viene después.

Por eso la primera entrada a nuevos países es con la **capa de gestión**:
prime cost, P&L, recetas y costeo, y el copiloto con IA. No con el POS.

Países: **Colombia** (actual), **México**, **Perú** y **Argentina**.

## Metas

1. Un restaurante de México, Perú o Argentina puede registrarse, elegir su país
   y ver todo en su moneda, con su formato de números y fechas, en su huso horario.
2. Sin usar nuestro POS, puede alimentar el P&L y el prime cost con:
   - un **cierre diario** rápido (venta del día y, si quiere, por canal), y
   - **importación de archivos** (Excel/CSV) de ventas y compras exportados de
     su POS o su contabilidad.
3. El costeo de recetas usa el **último precio de compra** del insumo.
4. El P&L, el dashboard y el copiloto destacan **porcentajes** (prime cost %,
   food cost %, labor cost %) y sus tendencias, que resisten la inflación.
5. El copiloto responde en la moneda y con el contexto del país del restaurante.
6. Agregar un país nuevo es agregar un perfil (datos), no programar.

## No-metas (por ahora)

- POS, facturación electrónica (SAT, SUNAT, ARCA/AFIP) o medios de pago locales
  fuera de Colombia.
- Integraciones directas con POS de otros países (vendrán después; los archivos
  importados indicarán cuáles priorizar).
- Multimoneda dentro de un mismo restaurante, conversión a dólares o moneda de
  referencia (ni siquiera en Argentina).
- Traducciones o variantes de español por país (toda la UI sigue en español
  neutro/colombiano; solo se ajustan términos que confundan, si aparecen).
- Precios y planes por país del propio RestroWizard.

## Anti-metas (sería un fracaso aunque funcione)

- Que un restaurante colombiano note **cualquier** cambio de comportamiento:
  sus cifras, cálculo de impuestos, día operativo, POS y facturación DIAN deben
  quedar exactamente igual.
- Que un restaurante de otro país vea módulos que no le aplican (DIAN, Nequi,
  PSE, impoconsumo, Rappi Colombia) o símbolos/formatos colombianos.
- Que el P&L dé cifras distintas entre pantallas por usar huso horario distinto
  (el problema que `src/lib/businessDay.ts` ya resolvió para Colombia).

## Restricciones y estado actual

- **Moneda y formato:** `src/lib/formatCurrency.ts` ya soporta COP, MXN, PEN y
  ARS, pero por defecto usa COP y casi ninguna llamada pasa la moneda. Hay
  `es-CO` fijo en ~44 sitios (28 archivos, la mayoría POS y finanzas) y ~29 usos
  de `toLocaleString` que heredan el idioma del navegador.
- **Huso horario y día operativo:** fijo en Bogotá (UTC−5) en
  `src/lib/businessDay.ts` (`BUSINESS_UTC_OFFSET_HOURS = -5`) y en ~47 lugares
  de SQL (`AT TIME ZONE 'America/Bogota'` en la línea base, cron y alertas
  diarias). México es UTC−6, Perú UTC−5, Argentina UTC−3.
- **Impuestos:** `restaurant_businesses.tax_config` (jsonb) con tipos `iva`,
  `impoconsumo`, `exento`; lo lee `useBusinessTaxConfig`.
- **País en la base:** `restaurant_businesses.country` existe con default
  `'México'` (texto libre), y otras tablas mezclan defaults `México`/`MXN` y
  `Colombia`/`COP`. Hay que normalizarlo.
- **Interruptores:** `src/config/features.ts` es global (constantes), no por
  restaurante; no sirve tal cual para ocultar módulos por país.
- **Cierre manual:** la tabla `daily_sales` (venta, cubiertos, food/labor/other
  cost) ya existe y `useAggregatedFinances` ya la suma al P&L junto con las
  órdenes del POS.
- **Facturas de compra:** `invoice-ocr` asume COP por defecto. El historial de
  precios existe (`inventory_price_history`, trigger `record_price_change`).
- **Regla del repo:** la lógica de negocio vive en la base (ADR 0001);
  migraciones nuevas en `supabase/migrations/` con prueba en `supabase/tests/sql/`.

## Enfoques considerados

| Enfoque | Qué es | A favor | En contra |
| --- | --- | --- | --- |
| **A. Perfil de país por restaurante** (elegido) | Cada restaurante tiene un país; el país trae moneda, locale, huso horario, impuestos y qué módulos aplican | P&L correcto en cada país; un país nuevo es un perfil; Colombia intacta | Tocar los formatos fijos y el huso horario en front y SQL |
| B. Solo moneda y formato configurables | Elegir moneda; impuestos a mano; módulos colombianos visibles | Sale en días | El dueño ve cosas que no le aplican, el costeo puede tratar mal el impuesto, y se termina haciendo A |
| C. Edición LATAM separada | Otra instancia o rama del producto | Aísla riesgos | Duplica el mantenimiento de todo; descartado |

Se eligió **A**: con cuatro países el esfuerzo se justifica y es la base para
las integraciones posteriores.

## Diseño (decidido en la conversación)

### 1. Perfil de país

Un catálogo de perfiles (datos, no código disperso) con, por país:

- código ISO (`CO`, `MX`, `PE`, `AR`), nombre, moneda (`COP`, `MXN`, `PEN`,
  `ARS`), locale de formato (`es-CO`, `es-MX`, `es-PE`, `es-AR`) y decimales;
- huso horario IANA por defecto (`America/Bogota`, `America/Mexico_City`,
  `America/Lima`, `America/Argentina/Buenos_Aires`);
- impuestos al consumo disponibles con sus tasas y si van incluidos en el
  precio (lo que hoy alimenta `tax_config`);
- módulos/capacidades que aplican (p. ej. facturación DIAN, Nequi/PSE/Wompi,
  impoconsumo, Rappi: solo `CO`).

El restaurante guarda su país (código ISO) y su huso horario; el resto se
deriva del perfil. Los restaurantes existentes quedan en `CO`.

### 2. Moneda, formato y fechas

Un único punto (hook/contexto del restaurante) entrega moneda y locale; todo
formato de dinero, número y fecha pasa por ahí. Se eliminan los `es-CO` fijos
y los `toLocaleString()` sin locale en las pantallas de la capa de gestión.

### 3. Día operativo por huso horario

El día operativo sigue siendo "fecha local − 6 h", pero la fecha local se
calcula con el huso horario del restaurante, igual en front y en SQL. Para
Colombia el resultado debe ser idéntico al actual (probarlo).

### 4. Módulos por país

Además de los interruptores globales de `features.ts`, una verificación por
país del restaurante oculta menú, portada y rutas de lo que no aplica.

### 5. Entrada de datos sin nuestro POS

- **Cierre diario** sobre `daily_sales`: pantalla rápida para digitar venta
  del día (y opcionalmente por canal), compras y nómina si no vienen de otro lado.
- **Importar archivo** (Excel/CSV) de ventas y de compras, con mapeo de
  columnas y vista previa antes de guardar. Las compras importadas actualizan el
  costo del insumo (último precio de compra) y su historial.

### 6. Porcentajes y último precio

- P&L, dashboard y copiloto muestran primero los porcentajes y su tendencia.
- El costo de la receta usa el último precio de compra del insumo.

### 7. Copiloto

Recibe país, moneda y huso horario del restaurante en su contexto, y responde
con esa moneda y razonando en porcentajes cuando compara períodos.

## Lo que queda a criterio de quien construye

- Dónde vive el catálogo de perfiles (tabla con semilla o archivo compartido
  front/edge) y cómo se expone a SQL.
- Cómo se pasa el huso horario a las funciones SQL que hoy usan Bogotá.
- Diseño de pantallas del cierre diario y de la importación.
- Orden de entrega por fases, siempre que Colombia nunca quede rota entre fases.
