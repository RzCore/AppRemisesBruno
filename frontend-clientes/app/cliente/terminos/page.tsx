'use client';

import { useRouter } from 'next/navigation';
import { ArrowLeft, PackageX, ShieldAlert, Scale } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';
import { TELEFONOS_FIJOS } from '@/lib/constants/telefonos';
import { FECHA_TERMINOS_TEXTO } from '@/lib/terminos';

function Seccion({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 space-y-2">
      <h2 className="text-base font-black text-slate-900 dark:text-white">{titulo}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{children}</div>
    </section>
  );
}

function Destacado({
  icono,
  titulo,
  children,
  tono,
}: {
  icono: React.ReactNode;
  titulo: string;
  children: React.ReactNode;
  tono: 'amber' | 'red';
}) {
  const estilos =
    tono === 'amber'
      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-100'
      : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-100';
  return (
    <div className={`p-4 rounded-2xl border ${estilos}`}>
      <p className="font-black text-sm flex items-center gap-2 mb-1.5">
        {icono}
        {titulo}
      </p>
      <div className="text-sm leading-relaxed space-y-1.5">{children}</div>
    </div>
  );
}

const INDICE = [
  ['aceptacion', '1. Aceptación'],
  ['servicio', '2. El servicio'],
  ['cuenta', '3. Tu cuenta'],
  ['precios', '4. Precios, pagos y cancelaciones'],
  ['conducta', '5. Conducta en el viaje'],
  ['objetos', '6. Objetos perdidos u olvidados'],
  ['responsabilidad', '7. Descargos de responsabilidad'],
  ['ubicacion', '8. Ubicación y notificaciones'],
  ['datos', '9. Datos personales'],
  ['baja', '10. Baja de la cuenta'],
  ['cambios', '11. Cambios en estos términos'],
  ['contacto', '12. Contacto y ley aplicable'],
] as const;

export default function TerminosPage() {
  const router = useRouter();

  const volver = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) router.back();
    else router.push('/cliente/app');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={volver}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Volver"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-black truncate">Términos y Condiciones</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">Última actualización: {FECHA_TERMINOS_TEXTO}</p>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-7 pb-16">
        <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          Estos términos regulan el uso de la aplicación de pasajeros de <strong>Remises Bruno</strong> (Chivilcoy,
          Provincia de Buenos Aires), en adelante “la remisería”. Leelos con atención: al crear tu cuenta o usar la app
          aceptás lo que dice este documento.
        </p>

        <nav className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">Contenido</p>
          <ul className="grid sm:grid-cols-2 gap-x-4 gap-y-1">
            {INDICE.map(([id, texto]) => (
              <li key={id}>
                <a href={`#${id}`} className="text-sm text-emerald-700 dark:text-emerald-400 hover:underline">
                  {texto}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <Seccion id="aceptacion" titulo="1. Aceptación">
          <p>
            Si no estás de acuerdo con estos términos, no uses la app: podés seguir pidiendo tu remís por teléfono.
          </p>
          <p>
            <strong>Menores de edad.</strong> Los menores pueden viajar y usar la app (por ejemplo, para ir y volver de
            la escuela) con la autorización de su madre, padre o tutor. El adulto responsable acepta estos términos en
            nombre del menor y responde por el uso de la cuenta, por los viajes que se pidan y por su pago. También puede
            pedir los viajes del menor desde su propia cuenta o por teléfono.
          </p>
        </Seccion>

        <Seccion id="servicio" titulo="2. El servicio">
          <p>
            La app te permite pedir y reservar viajes, ver el precio estimado, seguir al móvil asignado y comunicarte con
            la central. Los viajes los realizan choferes y vehículos habilitados que trabajan con la remisería.
          </p>
          <p>
            Cada pedido queda sujeto a la disponibilidad de móviles en ese momento. Los tiempos de llegada que muestra la
            app son <strong>estimados</strong> y pueden cambiar por el tránsito, el clima, cortes de calle u otras
            circunstancias. Una reserva confirmada se atiende en el horario pactado salvo causas de fuerza mayor, en cuyo
            caso la central te avisará.
          </p>
        </Seccion>

        <Seccion id="cuenta" titulo="3. Tu cuenta">
          <ul className="list-disc pl-5 space-y-1">
            <li>
              Ingresás con tu DNI y un PIN personal (y, si querés, podés activar el ingreso con la huella o biometría
              de tu celular). El PIN es secreto: no lo compartas con nadie.
            </li>
            <li>
              Al registrarte por primera vez te pedimos escanear el <strong>código de barras que trae el DNI</strong>{' '}
              (en el frente de la tarjeta) para validar que los datos sean reales y evitar cuentas falsas. Si no podés
              escanearlo, el coordinador de turno puede darte de alta en la central.
            </li>
            <li>Los datos que cargás (nombre, celular, correo, domicilio) tienen que ser verdaderos y estar actualizados.</li>
            <li>Sos responsable de los pedidos que se hagan desde tu cuenta.</li>
            <li>
              La remisería puede suspender o deshabilitar cuentas que se usen para pedidos falsos, que acumulen
              ausencias o cancelaciones reiteradas, o cuyo titular tenga conductas agresivas con choferes o personal.
            </li>
          </ul>
        </Seccion>

        <Seccion id="precios" titulo="4. Precios, pagos y cancelaciones">
          <p>
            El precio que muestra la app antes de pedir es un <strong>estimado</strong> calculado sobre el recorrido
            indicado y las tarifas vigentes. El importe final puede variar si cambia el recorrido, se agregan paradas,
            hay tiempo de espera, peajes o el destino es distinto del cargado.
          </p>
          <p>
            Si cancelás un viaje cuando el móvil ya está cerca o llegó, o si no te presentás en el lugar de origen, la
            remisería puede cobrarte un cargo por el traslado del móvil, según las tarifas vigentes. Los viajes no
            abonados quedan registrados como deuda de la cuenta.
          </p>
        </Seccion>

        <Seccion id="conducta" titulo="5. Conducta en el viaje">
          <ul className="list-disc pl-5 space-y-1">
            <li>Tratá con respeto al chofer, y él a vos. Podés reportar cualquier problema a la central.</li>
            <li>Usá el cinturón de seguridad y respetá las indicaciones de seguridad del chofer.</li>
            <li>
              Si viajás con mascota, silla de ruedas o necesitás baúl, indicalo al pedir el viaje. Los daños o la suciedad
              extraordinaria que se causen al vehículo podrán ser reclamados al pasajero.
            </li>
            <li>El chofer puede negarse a realizar un viaje si el pasajero pone en riesgo su seguridad o la del vehículo.</li>
          </ul>
        </Seccion>

        <section id="objetos" className="scroll-mt-20 space-y-2">
          <h2 className="text-base font-black text-slate-900 dark:text-white">6. Objetos perdidos u olvidados</h2>
          <Destacado
            tono="amber"
            icono={<PackageX className="w-5 h-5 shrink-0" />}
            titulo="La remisería no se hace cargo de objetos perdidos u olvidados"
          >
            <p>
              Tus pertenencias son tu responsabilidad durante todo el viaje. <strong>Remises Bruno no se responsabiliza
              por la pérdida, olvido, robo o daño</strong> de objetos personales, equipaje, documentos, dinero, celulares
              u otras pertenencias dejadas en los vehículos.
            </p>
            <p>
              Antes de bajar, revisá el asiento y el baúl. Si te olvidaste algo, avisá a la central lo antes posible: vamos
              a consultar con el chofer y, si el objeto aparece, coordinar la devolución, pero <strong>no garantizamos
              recuperarlo</strong>. El traslado para devolverlo puede tener costo.
            </p>
          </Destacado>
        </section>

        <section id="responsabilidad" className="scroll-mt-20 space-y-2">
          <h2 className="text-base font-black text-slate-900 dark:text-white">7. Descargos de responsabilidad</h2>
          <Destacado tono="red" icono={<ShieldAlert className="w-5 h-5 shrink-0" />} titulo="Lo que la app no puede garantizar">
            <ul className="list-disc pl-5 space-y-1">
              <li>
                La app se ofrece “tal como está”. Puede tener interrupciones, errores o demoras por fallas de internet,
                del celular, de los servidores o de servicios externos (mapas, GPS, notificaciones).
              </li>
              <li>
                Las direcciones, la ubicación del móvil en el mapa, las distancias y los tiempos son aproximados y
                dependen de servicios de terceros.
              </li>
              <li>
                La remisería no responde por demoras o viajes no realizados por causas ajenas a su control: tránsito,
                accidentes, clima, cortes de ruta, falta de señal, datos de origen o destino mal cargados, o fuerza mayor.
              </li>
              <li>
                Si la app no funciona, podés pedir tu remís a los teléfonos fijos de la central. No dependas solo de la
                app para viajes urgentes o médicos.
              </li>
              <li>
                El botón de emergencia (SOS) avisa a la central, pero no reemplaza a los servicios públicos de emergencia:
                ante una urgencia llamá al 911.
              </li>
            </ul>
          </Destacado>
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            Estas limitaciones rigen en la medida en que lo permite la ley. Nada de lo dicho aquí limita los derechos que
            te reconoce la Ley 24.240 de Defensa del Consumidor ni la responsabilidad que la ley impone al transportista
            por la seguridad del pasajero durante el viaje.
          </p>
        </section>

        <Seccion id="ubicacion" titulo="8. Ubicación y notificaciones">
          <p>
            La app usa la ubicación de tu celular, solo si la autorizás, para completar el origen del viaje y mostrarte el
            móvil en el mapa. Las notificaciones te avisan cuando el chofer acepta, está en camino o llegó. Podés
            desactivar ambos permisos desde tu celular, pero algunas funciones pueden dejar de andar.
          </p>
        </Seccion>

        <Seccion id="datos" titulo="9. Datos personales">
          <p>
            <strong>Escaneo del DNI (sin guardado de imágenes):</strong> el escaneo o foto del código de barras que trae
            el DNI se procesa únicamente en tu propio celular para leer tu nombre, apellido, DNI y fecha de nacimiento
            al momento de crear la cuenta. <strong>No guardamos ni enviamos ninguna foto o imagen de tu DNI</strong>, ni
            tampoco almacenamos el número de trámite.
          </p>
          <p>
            Usamos tus datos (DNI, nombre, celular, correo, domicilios, ubicación y viajes) solo para prestarte el
            servicio, coordinar los viajes con los choferes, cobrar, recuperar tu PIN y atender reclamos. No los vendemos
            ni los cedemos a terceros con fines comerciales. El chofer asignado ve tu nombre, tu teléfono y los datos del
            viaje mientras dura el servicio.
          </p>
          <p>
            Podés pedir acceder, corregir o eliminar tus datos en cualquier momento (Ley 25.326 de Protección de Datos
            Personales). Muchos los podés corregir vos mismo desde <strong>Mi Perfil</strong>.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma
            gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme
            lo establecido en el artículo 14, inciso 3 de la Ley Nº 25.326. La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA,
            en su carácter de Órgano de Control de la Ley Nº 25.326, tiene la atribución de atender las denuncias y
            reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes
            en materia de protección de datos personales.
          </p>
        </Seccion>

        <Seccion id="baja" titulo="10. Baja de la cuenta">
          <p>
            Podés dar de baja tu cuenta cuando quieras desde <strong>Mi Perfil → Dar de baja mi cuenta</strong>,
            confirmando con tu PIN. Al hacerlo:
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Se borran tus datos personales de la cuenta (nombre, DNI, celular, correo, foto y direcciones guardadas).</li>
            <li>Se cancelan tus reservas pendientes y dejás de recibir notificaciones.</li>
            <li>
              Los registros de los viajes ya realizados se conservan el tiempo que exigen las obligaciones contables y
              legales de la remisería.
            </li>
            <li>
              La baja no se puede deshacer. Podés volver a registrarte con tu DNI cuando quieras, pero vas a empezar con
              una cuenta nueva, sin el historial de viajes anteriores.
            </li>
          </ul>
          <p>
            No es posible dar de baja la cuenta mientras tengas un viaje pedido o en curso, o saldos pendientes con la
            remisería: en ese caso comunicate con la central.
          </p>
        </Seccion>

        <Seccion id="cambios" titulo="11. Cambios en estos términos">
          <p>
            La remisería puede actualizar estos términos. La fecha de la última actualización figura arriba. Si los
            cambios son importantes te lo vamos a avisar en la app; si seguís usándola después del aviso, se entiende que
            aceptás la nueva versión.
          </p>
        </Seccion>

        <section id="contacto" className="scroll-mt-20 space-y-2">
          <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Scale className="w-4 h-4" />
            12. Contacto y ley aplicable
          </h2>
          <div className="space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <p>Por consultas, reclamos, objetos olvidados o pedidos sobre tus datos, comunicate con la central:</p>
            <ul className="space-y-1">
              {TELEFONOS_FIJOS.map((t) => (
                <li key={t.tel}>
                  <a href={`tel:${t.tel}`} className="font-bold text-emerald-700 dark:text-emerald-400 hover:underline">
                    {t.display}
                  </a>
                </li>
              ))}
            </ul>
            <p>Estos términos se rigen por las leyes de la República Argentina.</p>
          </div>
        </section>
      </main>
    </div>
  );
}
