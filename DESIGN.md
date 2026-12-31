# Diseño de Sherlock DB

Decisiones aprobadas del sistema visual y de conversión para **Sherlock DB** (SaaS de análisis estático y linaje SQL sin conexión a bases de datos).

## Idea
Un **tablero de inspección estática SQL**: la propia landing demuestra el mecanismo real del producto con un trazado HTML vivo (`SQL → Nodos → Linaje por columna`), en registro sobrio técnico (híbrido *Enterprise Técnico + DevTools PLG*).

## Color
Paleta derivada del acero-petróleo corporativo del logotipo (`H = 232°–235°`), descartando el cliché "DevTools morado-cian sobre negro puro" y los neutros cálidos envejecidos. 65–75 % neutros limpios, 15–25 % tinta estructural, 5–10 % un único acento reservado a actuar y seleccionar.

| Rol | Claro (OKLCH) | Oscuro (OKLCH) | Uso | Contraste calculado |
|---|---|---|---|---|
| `--bg` | `oklch(98.5% 0.004 235)` | `oklch(14% 0.012 235)` | Fondo principal de página | Base |
| `--surface` | `oklch(100% 0 0)` | `oklch(18% 0.014 235)` | Tarjetas, paneles, tablas | — |
| `--surface-raised` | `oklch(95.8% 0.006 235)` | `oklch(22.5% 0.016 235)` | Bandas sutiles y hover | — |
| `--ink` | `oklch(21% 0.022 235)` | `oklch(95% 0.005 235)` | Texto principal y encabezados | 16.93:1 (claro) · 17.20:1 (oscuro) |
| `--ink-muted` | `oklch(45% 0.016 235)` | `oklch(74% 0.012 235)` | Texto secundario y metadatos | 7.10:1 (claro) · 8.64:1 (oscuro) |
| `--accent` / `--on-accent` | `oklch(44% 0.095 232)` / `oklch(99% 0 0)` | `oklch(72% 0.105 232)` / `oklch(14% 0.018 232)` | CTA principal y selección activa | 7.34:1 (claro) · 8.19:1 (oscuro) |
| `--border-control` | `oklch(55% 0.016 235)` | `oklch(56% 0.018 235)` | Bordes de campos y botones | 4.63:1 (claro) · 4.29:1 (oscuro) |
| `--focus` | `oklch(48% 0.12 232)` | `oklch(74% 0.11 232)` | Anillo `:focus-visible` (2 px) | 5.95:1 (claro) · 8.81:1 (oscuro) |
| `--success` · `--warning` · `--error` | Verde / Ámbar / Rojo semánticos | Luminosidad elevada en oscuro | Siempre acompañados de texto o icono | ≥ 4.5:1 |

## Tipografía
| Rol | Familia | Tamaño / línea | Peso |
|---|---|---|---|
| Display / H1 (Landing) | Inter | `clamp(2rem, 1.35rem + 2.8vw, 3.5rem)` / `1.08` (`text-wrap: balance`) | 700 |
| H2 (Secciones) | Inter | `clamp(1.375rem, 1.15rem + 1vw, 1.875rem)` / `1.18` | 700 |
| Cuerpo | Inter | `1rem` (`16 px`) / `1.6` (medida máx. `62ch`) | 400–500 |
| Código, SQL y cifras | JetBrains Mono | `0.8125rem` (`13 px`) / `1.55` (`tabular-nums`) | 500–600 |

## Espacio, radios y profundidad
- **Escala base 4 px:** `4, 8, 12, 16, 24, 32, 48, 64, 96 px` y `--space-section: clamp(3.5rem, 6vw, 5.5rem)`.
- **Radios:** `8 px` en botones/inputs, `12–16 px` en tarjetas y bloques, `9999 px` en avatares.
- **Profundidad:** en claro, bordes de `1 px` + sombra sutil en el escenario principal; en oscuro, elevación por luminosidad (`14% → 18% → 22.5%`).

## Componentes
- **TopBar** (`frontend/src/components/TopBar.tsx`): barra primaria de `56 px` responsive a `375 px` (sin colisiones, targets táctiles cómodos) + franja de herramientas exclusiva del Workspace.
- **LandingView** (`frontend/src/components/LandingView.tsx`):
  - Hero split/compacto visible en 5 s a `375 px` y `1440 px` con 1 CTA principal + click-trigger pegado + escenario interactivo HTML vivo del trazado SQL.
  - Carrusel de 12 motores SQL (`EngineMarquee.tsx`) con pausa en hover y `prefers-reduced-motion`.
  - Sección de capacidades en pestañas limpias con demostración interactiva real (linaje, remotos, sincronización, exportación).
  - Casos de ejemplo en tarjetas 100% clicables (toda la tarjeta abre el caso en Workspace).
  - Bloque de FAQ nativo con `<details>` (5 dudas reales de seguridad, dialectos, límites y planes).
  - Cierre con CTA repetido + footer operativo limpio.
- **Modales** (`LoginModal.tsx`, `CheckoutModal.tsx`, `ExportModal.tsx`): mutuamente excluyentes en `App.tsx` (**nunca** se anida un diálogo dentro de otro).

## Tono
| Rasgo | Suena así | No suena así |
|---|---|---|
| Directo y técnico | «Pega un script SQL y traza qué tabla alimenta cada columna en segundos.» | «Revoluciona tu arquitectura de datos al siguiente nivel sin complicaciones.» |
| Honesto sobre límites | «Gratis hasta 3 análisis sin cuenta o 15/día registrándote. Sin tarjeta.» | «¡Oferta limitada! Solo por hoy acceso exclusivo.» |

## Decisiones y excepciones
| Fecha | Decisión | Motivo |
|---|---|---|
| 2026-12-27 | Un solo modal activo simultáneamente (`activeModal` en `App.tsx`) | Cumplir disciplina anti-nested-dialog y evitar superposición de foco/overlays. |
| 2026-12-27 | Omitir sección de testimonios y logos de clientes | No inventar prueba social sin evidencia real atribuible. |
| 2026-12-27 | Mantener idioma por defecto `EN` con cambio `EN/ES` | Preferencia explícita del proyecto manteniendo soporte bilingüe completo. |
