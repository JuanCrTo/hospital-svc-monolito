# Pruebas de integridad (seguridad, concurrencia y dinero)

Pruebas de extremo a extremo contra una **base desechable**. Cada una crea su propia BD, aplica todas las migraciones, levanta la API como `hospital_app` (con RLS activo) y ataca condiciones de carrera, reglas de BD y aislamiento entre hospitales. Nunca tocan la base de desarrollo.

## Requisitos

- Docker Desktop en ejecución.
- Dependencias instaladas (`npm install` en `hospital-b`).
- Puertos libres: 55432 (PostgreSQL), 55672 (RabbitMQ) y 4999 (API). Se cambian con `IT_PG_PORT`, `IT_MQ_PORT` e `IT_API_PORT`.

## Uso

```bash
# Todas las pruebas (crea y elimina sus contenedores)
./test/integrity/run.sh

# Solo algunas
./test/integrity/run.sh rls-pool invoice-payments

# Conservar los contenedores para inspeccionar después
KEEP_CONTAINERS=1 ./test/integrity/run.sh sign
./test/integrity/containers.sh down
```

Los logs de la API, las migraciones y la salida de cada prueba quedan en `test/integrity/.output/` (ignorado por git).

## Pruebas

| Prueba | Fase | Qué garantiza |
| --- | --- | --- |
| `tenant-isolation` | 1 | Un hospital no ve ni modifica datos de otro; las sedes aíslan sus encuentros; la API no es superusuario. La revocación de acceso, la desactivación de un usuario y el retiro de la elevación de plataforma cortan las sesiones al instante. Rotación de refresh tokens con detección de reutilización. |
| `rls-pool` | 1 | Con el pool de conexiones saturado, ninguna petición consulta con el hospital, usuario o elevación de otra. |
| `rbac` | 1 | Sin roles no hay acceso. Anti-escalada. Protección del administrador. Separación de funciones al asignar roles y al ejecutar (quien prescribe no dispensa, ni siendo `tenant_admin`). |
| `abac-reset` | 1 | Relación médico-paciente por id de recurso y acceso de emergencia auditado. Restablecimiento con enlace de un solo uso, sin enumerar correos ni registrar enlaces en los logs. |
| `invitation-email-status` | 1 | El estado del correo de cada invitación (en cola, enviado, fallido con motivo) queda registrado con un Mailgun falso; solo lo ve el hospital dueño o la plataforma; reenviar revoca la anterior. |
| `password-reset-email-status` | 1 | «Olvidé mi contraseña»: el estado del correo queda en `password_reset_tokens` (pending → sent con Message-Id, fallo permanente o transitorio agotado → failed con motivo) solo para auditoría/soporte; la respuesta pública es idéntica exista o no la cuenta y no revela el estado. Mailgun falso (puerto 4392). |
| `welcome-email` | 1 | Bienvenida con plantilla `welcome`, nombre y enlace según quién la recibe: paciente del portal → `/portal/login`, empleado con cuenta → `/login` con el primer nombre de su ficha de empleado del hospital (sin ficha → «Usuario»); ninguno apunta al marcador anterior. Mailgun falso (puerto 4995). |
| `email-retries-webhooks` | 1 | Reintentos con espera ante errores transitorios del proveedor, cola de muertos ante permanentes o agotados (sin reenviar lo ya `sent`), webhook de Mailgun con firma válida/inválida/repetida, rebote y queja → supresión. Mailgun falso (puerto 4996). |
| `platform-create-tenant-invite` | 1 | Alta de hospital con administrador: devuelve `invitationId` y el estado del correo (sent / failed / sin invitación si ya tiene cuenta / sin admin). Mailgun falso (puerto 4994). |
| `resend-invitation` | 1 | Reenviar invitación a un empleado pendiente: nueva invitación, la anterior revocada (enlace viejo inválido), 409 si ya activó, 403 sin permiso, 404 de otro hospital, 429 por límite, auditoría. Mailgun falso (puerto 4993). |
| `file-content` | 1 | Los archivos subidos deben ser lo que dicen ser: un ejecutable o HTML renombrado como PDF/imagen se rechaza (400) antes de guardarse; los rechazados no dejan registro. |
| `patient-document-encounter` | 1 | Documentos del paciente ligados a un encuentro (consentimiento, epicrisis): solo de su mismo paciente y hospital, filtro por encuentro, descarga idéntica, permisos y aislamiento entre hospitales. Usa almacenamiento en memoria. |
| `document-roles` | 1 | Quién sube (`document:write`), anula (`document:void`) y lee documentos del paciente por rol. Almacenamiento en memoria. |
| `portal-documents-by-encounter` | 1 | El portal agrupa los documentos por atención; un paciente no ve atenciones ni documentos de otro; el personal no usa el endpoint del portal; las cargas del personal avisan al paciente y las suyas no. Almacenamiento en memoria. |
| `portal-sections` | 1 | Menú del portal: `GET /portal/me/sections` (facturas no borrador, autorizaciones, cobertura activa), aislamiento entre pacientes y hospitales, 401 sin token y 403 para el personal. |
| `portal-clinical-history` | 1 | «Mi historia clínica»: solo atenciones cerradas con diagnósticos y notas de egreso vigentes, incapacidades y epicrisis, alergias vigentes; sin notas internas ni encuentros abiertos; aislamiento entre pacientes y hospitales; personal sin acceso; lectura auditada. Almacenamiento en memoria. |
| `clinical-confidentiality` | 2 | Marca de confidencialidad: el portal oculta diagnósticos y notas marcados (regla por defecto CIE-10 F/VIH/violencia sexual, también en registros anteriores sin marca), aviso genérico fijo, el personal ve todo, cambio de marca por enmienda auditado, la BD rechaza UPDATE, aislamiento. |
| `portal-self-booking` | 4 | Autoagendamiento del portal: cupos reales (sin ocupados, pasados, festivos, ausencias ni fuera del horizonte), reserva atómica (carrera de 2 pacientes: gana 1), tope por paciente bajo concurrencia, cancelar libera el cupo, aviso en portal, auditoría, aislamiento entre hospitales. |
| `portal-medication-requests` | 2 | Solicitudes de renovación/entrega desde el portal: solo fórmulas propias y vigentes, sin duplicar (también simultáneas), cancelación solo pendiente, decisión con motivo por permiso (`prescription:write` renovaciones, `dispensing:write` entregas), aprobar renovación no crea fórmula, entregada solo tras dispensar, trigger, RLS, aviso y auditoría. |
| `medication-request-parameters` | 2 | Ventanas de las solicitudes de medicamentos como parámetro del hospital: defectos 30/90, el valor aprobado cambia lo que se acepta, propuesta pendiente no se aplica, fuera de rango → defecto, aislamiento por hospital, endpoint de ventanas solo para el paciente, aviso con tipo `medication`. |
| `parameter-catalog` | 2 | Plantilla de parámetros conocidos: `GET /parameters/catalog` muestra las ventanas del portal con defecto/rango y si están definidas; `POST /parameters/catalog/apply` las crea con el código exacto sin duplicar (también 3 simultáneas), 403 sin `parameter:write`, auditoría, el portal usa lo creado y aislamiento entre hospitales. |
| `patient-emails` | 1 | Correos al paciente con Mailgun falso (puerto 4997): resultado sin datos clínicos, recordatorio único, nada para canceladas, confirmaciones, preferencia de no recibir, estados sent/failed/skipped, aislamiento RLS. |
| `billing-supports` | 3 | Soportes de facturación (factura, respuesta a glosa, autorización) ligados a su recurso del mismo paciente y hospital; permisos de módulo; fuera del expediente general y del portal, y las rutas generales/portal no los alcanzan por id; sin aviso al paciente. Almacenamiento en memoria. |
| `download-streaming` | 1 | Descargas de 10 y 24 MB idénticas con `Content-Length`, 20 simultáneas sin crecer la memoria, 10 cortes del cliente sin dañar la API, adjunto de orden por `pipeDownload`. Imprime métricas `METRIC`. |
| `malware-scan` | 1 | PDF con EICAR → 400 sin revelar la firma; PDF limpio → 201 y solo él queda registrado. **Requiere ClamAV** en 127.0.0.1:53310: `docker run -d --name his-it-clamav-e -p 53310:3310 clamav/clamav:stable` (esperar a que cargue firmas) y borrarlo después. |
| `malware-security-event` | 1 | EICAR → 400 y evento `malware_detected` (blocked) con hospital/actor/IP y firma, sin nombre ni carpeta; la cadena de `security_events` sigue íntegra. **Requiere ClamAV** en 127.0.0.1:53320 (`docker run -d --name his-it-clamav-j -p 127.0.0.1:53320:3310 clamav/clamav:stable`). |
| `malware-event-throttle` | 1 | Límite de eventos `malware_detected` por actor (personal y portal): máximo N por ventana, resumen de suprimidos, `tenant_id` en los del portal, cadena íntegra. **Requiere ClamAV** en 127.0.0.1:53330 (`docker run -d --name his-it-clamav-m -p 127.0.0.1:53330:3310 clamav/clamav:stable`). |
| `storage-monitor` | 1 | Monitoreo de almacenamiento con proveedor falso: solo plataforma, umbrales de aviso/crítico, huérfanos por carpeta de hospital sin ids de pacientes, totales vigentes/anulados, informe guardado inmutable y con RLS. |
| `audit-integrity` | 1 | Bitácora inmutable y encadenada (detecta alteraciones). Eventos de autenticación, límite de intentos, IP confiable. Lecturas clínicas auditadas. |
| `audit-atomicity` | 1 | Si la auditoría no se puede escribir, el cambio se revierte (13 operaciones representativas). |
| `audit-anchors` | 1 | El anclaje externo detecta borrado o reescritura de los registros más recientes. |
| `patient-safety` | 2 | Alergias con reactividad cruzada; dispensación única aun con peticiones simultáneas; una sola admisión activa por paciente. |
| `clinical-legal` | 2 | Encuentro cerrado = historia sellada; enmiendas lineales con motivo; garantías en BD. |
| `sign` | 2 | Firma del cierre: solo el profesional (o dirección médica con motivo), con diagnóstico principal vigente; ninguna nota entra después del sellado. |
| `clinical-model` | 2 | Antecedentes versionados, transiciones de procedimientos, estados de cama, urgencias ↔ hospitalización y dosificación estructurada, bajo concurrencia. |
| `dispense-fefo` | 3 | Nunca se dispensan lotes vencidos; FEFO entre lotes; sin deadlocks ni sobregiro. |
| `inventory-ledger` | 3 | El saldo de cada lote sale solo del libro de movimientos (trigger); entradas y ajustes validados con motivo de catálogo; bajas grandes aprobadas por otra persona; sin saldos negativos bajo concurrencia. |
| `credit-notes` | 3 | Las facturas emitidas no se anulan: se ajustan con notas crédito numeradas e inmutables; no se acredita lo ya pagado; carreras con pagos y entre notas. |
| `insured-billing` | 3 | Cuenta al pagador con precios del convenio (desviación con motivo), copago/cuota moderadora según afiliación, autorizaciones exigidas y consumidas al emitir (sin gastar dos veces el mismo cupo), portal que solo muestra lo que debe el paciente, radicación solo de cuentas del pagador. |
| `inventory-cost-returns` | 3 | Costo unitario obligatorio en la entrada, promedio ponderado calculado por la BD, dispensación valorizada, devoluciones de pacientes al mismo lote (nunca más de lo dispensado, ni a lotes vencidos, también bajo concurrencia), valorización, kardex y conciliación. |
| `appointments-integrity` | 4 | Sin doble reserva del mismo profesional ni del mismo paciente en ninguna sede (también bajo concurrencia y saltándose la API), agendas sin solaparse, máquina de estados en BD, llegada contra cancelación simultáneas, cupos alineados a la agenda, medianoche, pasado, inasistencia, tope del portal con reservas simultáneas, disponibilidad en la fecha local de cada sede y a través del cambio de horario de verano, auditoría. |
| `shifts` | — | Turnos: sin cruces del mismo empleado en ninguna sede (también con SQL directo y 4 asignaciones simultáneas), descanso y tope semanal, licencias que bloquean, máquina de estados, publicación, intercambio atómico con tercera persona, cobertura, horas dominicales/festivas, aislamiento y auditoría. |
| `payroll` | — | Nómina: contratos sin solaparse y salario inmutable, parámetros sin sembrar (422 si faltan), liquidación con cálculo exacto, totales por trigger, periodos con separación de funciones (incluso `tenant_admin`), colillas inmutables y «solo propio», CSV, vacaciones, concurrencia al liquidar y aprobar, auditoría de lecturas de salarios. |
| `rooms` | — | Consultorios: estado con historial inmutable, sin cruces de citas ni agendas por consultorio (SQL directo y 6 reservas simultáneas), mantenimiento contra reserva simultánea, herencia desde la agenda, reserva sin consultorio igual que antes, portal sin regresiones, ocupación, aislamiento y auditoría. |
| `reports` | — | Reportes gerenciales (solo lectura): cada cifra (citas/no-show, consultorios, camas, TAT, facturación, recaudo, cartera por edades, glosas, EPS/servicio, inventario, vencimientos, cobertura de turnos, costo laboral) contra datos sembrados y SQL independiente; dinero y salarios solo con `report:financial`; alcance por sede; rango máximo configurable (`reports.env`); comparativo; CSV auditado y neutralizado; tablas opcionales ausentes; aislamiento entre hospitales. |
| `purchasing` | — | Compras: totales calculados por la BD y proveedor activo, líneas inmutables, estados con historial, aprobación por persona distinta con tope configurable (segundo aprobador, también simultáneo), recepción parcial/total sin exceder lo pedido (trigger y 6 recepciones simultáneas), idempotencia, lotes al inventario con costo en la misma transacción, cierre/anulación con motivo, conciliación, indicadores, CSV, separación de funciones, aislamiento y auditoría de lecturas de precios. |
| `maintenance` | — | Mantenimiento de equipos: planes por frecuencia (próxima fecha calculada por la BD), generación preventiva idempotente (también con 6 ejecuciones simultáneas), máquina de estados por trigger, equipo `in_maintenance`/`active` en la misma transacción (una sola orden con inactividad por equipo, también bajo concurrencia), costos exactos y downtime calculados, aprobación de costo alto por otra persona (solicitante y quien completa excluidos), historial inmutable, indicadores, CSV auditado, aislamiento y auditoría. |
| `indicators` | — | Indicadores de gestión: definiciones sobre fuentes cerradas (inmutables, solo se inactivan), metas con vigencia e historial inmutable (sede antes que hospital, orden de umbrales por trigger), cálculo de periodos idempotente también con 6 ejecuciones simultáneas, semáforo resuelto por la BD (función pura `indicator_status`, estado/metas no falsificables), alertas en rojo con el último valor, serie y tendencia, valores financieros solo con `report:financial`, fuentes opcionales ausentes (`to_regclass`), CSV auditado y neutralizado, RLS, permisos y auditoría. |
| `equipment` | — | Equipos médicos: código EQ- correlativo por hospital (altas simultáneas), marca/modelo/serie únicos, máquina de estados y baja final por trigger, historial inmutable, traslados entre sedes con auditoría, calibraciones inmutables y alertas de vencimiento, depreciación lineal, CSV auditado, permisos y aislamiento. |
| `service-config` | — | Configuración de servicios: servicios por sede (inactivar con motivo, sin borrado, REPS/nombre únicos, historial inmutable por trigger), horarios sin solapes (EXCLUDE gist), banderas de módulo por hospital/sede con historial inmutable, resolución efectiva (hospital apagado domina), concurrencia, RLS, permisos y auditoría. |
| `hospital-parameters` | — | Parámetros del hospital: definiciones tipadas (int/decimal/bool/enum/string/json) validadas por la BD, sin valores sembrados, versiones inmutables con motivo/autor/vigencia (6 cambios simultáneos), resolución sede → hospital → defecto con acceso por sede, parámetros sensibles con aprobación de una segunda persona (también 2 aprobaciones simultáneas), perfil institucional con NIT/DV, REPS y zona IANA con historial inmutable, aislamiento entre hospitales, permisos y auditoría de lecturas sensibles. |
| `suppliers` | — | Proveedores: NIT con DV DIAN (API y BD) y único por hospital, código PRV- consecutivo, estados con motivo e historial inmutable (carrera de 6 cambios), contactos, documentos con vencimiento y alertas, evaluaciones inmutables con promedio, datos bancarios enmascarados con permiso `supplier:banking` y lectura auditada, separación de funciones, CSV auditado, aislamiento y auditoría. |
| `catalog` | — | Catálogos: tipos de sistema inmutables y tipos propios con patrón de códigos, ítems globales + del hospital (código único también bajo 6 altas simultáneas, sin pisar globales, trigger de patrón), sin borrar e inactivación con motivo (carrera de 6), historial inmutable escrito por la BD, vigencia y validación para otros módulos, búsqueda paginada, importación CSV todo-o-nada, idempotente y concurrente, exportación CSV auditada y neutralizada, aislamiento, RLS y auditoría. |
| `admin-dashboard` | — | Dashboard administrativo (solo lectura): usuarios, membresías y sesiones contra SQL independiente; eventos de seguridad atribuidos al hospital (también los bloqueos); integridad de la cadena y del anclaje (alteración y borrado detectados, trigger deshabilitado); colas de pendientes entre módulos con antigüedad y tablas ausentes; uso por módulo y día en la zona de la sede; salud (BD, migraciones, RabbitMQ caído); alcance por sede (secciones de hospital completo no disponibles), sin claves clínicas ni de dinero, aislamiento y auditoría de cada lectura. |
| `invoice-payments` | 3 | Carreras editar/emitir y anular/pagar; pagos en línea en dos fases, idempotentes y conciliables. |
| `finance` | 3 | Pagadores, convenios y tarifas, cotizador, radicación; no se anula una factura radicada. |

## Escribir una prueba nueva

Crear `specs/<nombre>.e2e.mjs` usando `lib.mjs`:

```js
import { call, check, report, setupTenant } from '../lib.mjs'

const { tokens } = await setupTenant('xx', 'admin@t.test', [['doc@t.test', ['physician']]])
const r = await call('GET', '/patients', tokens.admin)
check('lista pacientes', r.status === 200)
report()
```

Usuarios sembrados (contraseña `Pass#2026x`): `platform@t.test` (administrador de plataforma), `admin@t.test`, `badmin@t.test`, `doc@t.test`, `dir@t.test`, `local@t.test`, `billing@t.test`, `cashier@t.test`, entre otros (ver `reset.sh`).
