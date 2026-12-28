import { Resend } from 'resend';

function getResendClient(): Resend {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error('RESEND_API_KEY no está configurada en las variables de entorno');
  }
  return new Resend(apiKey);
}

function getSender(): string {
  const fromEmail = process.env.FROM_EMAIL || 'notificaciones@rzcore.dev';
  const fromName = process.env.FROM_NAME || 'Remises Bruno';
  return `${fromName} <${fromEmail}>`;
}

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
  rolLabel: string = 'Personal'
): Promise<void> {
  const resend = getResendClient();
  const { error } = await resend.emails.send({
    from: getSender(),
    to: [to],
    subject: 'Restablecer contraseña — Remises Bruno',
    html: `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 40px 20px;">
        
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); border-radius: 16px 16px 0 0; padding: 32px; text-align: center;">
          <img src="https://clientes.brunoremises.com.ar/LogoBruno.jpg" alt="Remises Bruno" width="84" height="84" style="display: block; margin: 0 auto 14px auto; border-radius: 16px; object-fit: cover;" />
          <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Remises Bruno</h1>
          <p style="margin: 6px 0 0; color: #94a3b8; font-size: 13px;">Acceso Interno • ${rolLabel}</p>
        </div>

        <!-- Body -->
        <div style="background: #ffffff; border-radius: 0 0 16px 16px; padding: 40px 32px; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
          <h2 style="margin: 0 0 16px; color: #1e293b; font-size: 20px; font-weight: 600;">Recuperá o cambiá tu contraseña</h2>
          <p style="margin: 0 0 24px; color: #475569; font-size: 15px; line-height: 1.6;">
            Recibimos una solicitud para cambiar la contraseña de tu cuenta en <strong>Remises Bruno</strong>.
            Tocá el botón de abajo para elegir tu nueva clave de acceso.
          </p>

          <!-- CTA Button -->
          <div style="text-align: center; margin: 32px 0;">
            <a href="${resetUrl}" 
               style="display: inline-block; background: linear-gradient(135deg, #2563eb, #1d4ed8); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 10px; font-size: 15px; font-weight: 600; letter-spacing: 0.3px;">
              Cambiar mi contraseña
            </a>
          </div>

          <!-- Warning -->
          <div style="background: #fef3c7; border: 1px solid #fcd34d; border-radius: 8px; padding: 16px; margin: 24px 0;">
            <p style="margin: 0; color: #92400e; font-size: 13px;">
              ⏱️ <strong>Este enlace es válido por 1 hora.</strong> Si no solicitaste este cambio, podés ignorar este correo de forma segura.
            </p>
          </div>

          <!-- Fallback URL -->
          <p style="margin: 24px 0 0; color: #94a3b8; font-size: 12px; line-height: 1.6;">
            Si el botón no abre, copiá y pegá este enlace en tu navegador:<br/>
            <a href="${resetUrl}" style="color: #2563eb; word-break: break-all;">${resetUrl}</a>
          </p>
        </div>

        <!-- Footer -->
        <div style="text-align: center; margin-top: 24px;">
          <p style="margin: 0; color: #94a3b8; font-size: 12px;">
            © ${new Date().getFullYear()} <strong>Remises Bruno</strong> · Sistema Interno de Gestión y Flota
          </p>
        </div>

      </div>
    `,
  });

  if (error) {
    console.error('Error enviando email de recuperación con Resend:', error);
    throw new Error(`Error al enviar email: ${error.message}`);
  }
}

export async function sendPasswordChangedEmail(to: string): Promise<void> {
  // Evitar enviar a correos internos o sintéticos locales
  if (!esEmailRealChofer(to)) return;

  try {
    const resend = getResendClient();
    await resend.emails.send({
      from: getSender(),
      to: [to],
      subject: 'Tu contraseña ha sido actualizada — Remises Bruno',
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 40px 20px;">
          <div style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); border-radius: 16px 16px 0 0; padding: 28px; text-align: center;">
            <img src="https://clientes.brunoremises.com.ar/LogoBruno.jpg" alt="Remises Bruno" width="72" height="72" style="display: block; margin: 0 auto 12px auto; border-radius: 14px; object-fit: cover;" />
            <h1 style="margin: 0; color: #ffffff; font-size: 22px; font-weight: 700;">Remises Bruno</h1>
          </div>
          <div style="background: #ffffff; border-radius: 0 0 16px 16px; padding: 32px; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
            <h2 style="margin: 0 0 14px; color: #059669; font-size: 19px; font-weight: 700;">✅ Contraseña actualizada con éxito</h2>
            <p style="margin: 0; color: #475569; font-size: 15px; line-height: 1.6;">
              Te confirmamos que la contraseña de tu cuenta en <strong>Remises Bruno</strong> fue modificada recientemente. Ya podés ingresar con tu nueva clave.
            </p>
          </div>
        </div>
      `,
    });
  } catch (err) {
    console.warn('No se pudo enviar aviso de confirmación de cambio de clave:', err);
  }
}

export async function sendFelevalPasswordAlertEmail(
  to: string,
  artNombre: string,
  portalEmail: string,
  detalleError: string
): Promise<void> {
  if (!to) return;
  try {
    const resend = getResendClient();
    const { error } = await resend.emails.send({
      from: getSender(),
      to: [to],
      subject: `⚠️ Cambiar clave de ${artNombre} (Feleval) — Remises Bruno`,
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 32px 18px;">
          <div style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); border-radius: 16px 16px 0 0; padding: 26px; text-align: center;">
            <img src="https://clientes.brunoremises.com.ar/LogoBruno.jpg" alt="Remises Bruno" width="72" height="72" style="display: block; margin: 0 auto 12px auto; border-radius: 14px; object-fit: cover;" />
            <h1 style="margin: 0; color: #ffffff; font-size: 21px; font-weight: 700;">Remises Bruno • Sincronización ART</h1>
          </div>
          <div style="background: #ffffff; border-radius: 0 0 16px 16px; padding: 30px 26px; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
            <h2 style="margin: 0 0 12px; color: #b45309; font-size: 18px; font-weight: 700;">⚠️ Es necesario cambiar la clave de Feleval</h2>
            <p style="margin: 0 0 16px; color: #334155; font-size: 14px; line-height: 1.6;">
              La sincronización automática de viajes para <strong>${artNombre}</strong> no pudo iniciar sesión en el portal de Feleval con el usuario <strong>${portalEmail}</strong>.
            </p>
            <div style="background: #fef3c7; border: 1px solid #fcd34d; border-radius: 10px; padding: 14px; margin: 16px 0;">
              <p style="margin: 0; color: #92400e; font-size: 13px;">
                <strong>Motivo detectado:</strong> ${detalleError}
              </p>
            </div>
            <p style="margin: 0 0 18px; color: #475569; font-size: 14px; line-height: 1.6;">
              <strong>Pasos a seguir:</strong><br/>
              1. Ingresá a <a href="https://app.feleval.com.ar/users/sign_in" style="color: #2563eb;">https://app.feleval.com.ar/users/sign_in</a> y actualizá la contraseña.<br/>
              2. Luego entrá al módulo <strong>ART y Empresas</strong> en <a href="https://admin.brunoremises.com.ar" style="color: #2563eb;">admin.brunoremises.com.ar</a> y guardá la nueva contraseña en <strong>Sync Portal</strong> de ${artNombre}.
            </p>
            <p style="margin: 0; color: #94a3b8; font-size: 12px;">
              Fecha del intento: ${new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })} hs
            </p>
          </div>
        </div>
      `
    });
    if (error) {
      console.error('Error enviando alerta de clave Feleval con Resend:', error);
    }
  } catch (err) {
    console.error('No se pudo enviar alerta de clave Feleval:', err);
  }
}

export interface CierreTurnoPropietarioEmailData {
  propietarioNombre: string;
  choferNombre: string;
  numeroChofer: string;
  vehiculoPatente: string;
  vehiculoModelo: string;
  fechaInicio: Date | string;
  fechaFin: Date | string;
  totalViajes: number;
  kmTotalConectado: number;
  kmConPasajero: number;
  bruto: number;
  comisionChofer30: number;
  comisionAgencia20: number;
  comisionAgencia15: number;
  combustible: number;
  otrosGastos: number;
  netoAuto: number;
  totalEfectivo: number;
  totalTransferenciaAgencia: number;
  totalTransferenciaPropia: number;
  totalCuentaCorriente: number;
  gastosDetalle?: Array<{ tipo: string; monto: number; descripcion?: string | null }>;
}

export async function sendCierreTurnoPropietarioEmail(
  to: string,
  data: CierreTurnoPropietarioEmailData
): Promise<void> {
  const emailNorm = String(to || '').trim();
  if (!emailNorm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) return;
  if (!process.env.RESEND_API_KEY) {
    console.info(`[CierreTurnoEmail] RESEND_API_KEY no configurada. Destinatario pendiente: ${emailNorm}`);
    return;
  }

  const fmt = (n: number) =>
    `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtFecha = (d: Date | string) =>
    new Date(d).toLocaleString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const gastosHtml =
    data.gastosDetalle && data.gastosDetalle.length > 0
      ? `
        <div style="margin-top: 18px; padding-top: 14px; border-top: 1px solid #e2e8f0;">
          <p style="margin: 0 0 8px; color: #334155; font-size: 13px; font-weight: 700;">Detalle de gastos del turno:</p>
          <ul style="margin: 0; padding-left: 18px; color: #475569; font-size: 13px; line-height: 1.6;">
            ${data.gastosDetalle
              .map(
                (g) =>
                  `<li><strong>${g.tipo}</strong>: ${fmt(g.monto)}${g.descripcion ? ` — ${g.descripcion}` : ''}</li>`
              )
              .join('')}
          </ul>
        </div>
      `
      : '';

  try {
    const resend = getResendClient();
    const { error } = await resend.emails.send({
      from: getSender(),
      to: [emailNorm],
      subject: `Cierre de Turno ${data.vehiculoPatente} (${data.choferNombre}) — Remises Bruno`,
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 32px 18px;">
          <div style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); border-radius: 16px 16px 0 0; padding: 26px; text-align: center;">
            <img src="https://clientes.brunoremises.com.ar/LogoBruno.jpg" alt="Remises Bruno" width="68" height="68" style="display: block; margin: 0 auto 10px auto; border-radius: 14px; object-fit: cover;" />
            <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">Detalle de Cierre de Turno</h1>
            <p style="margin: 6px 0 0; color: #94a3b8; font-size: 13px;">Vehículo ${data.vehiculoPatente} · ${data.vehiculoModelo}</p>
          </div>

          <div style="background: #ffffff; border-radius: 0 0 16px 16px; padding: 28px 24px; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
            <p style="margin: 0 0 16px; color: #334155; font-size: 14px; line-height: 1.5;">
              Hola <strong>${data.propietarioNombre || 'Propietario'}</strong>, el chofer <strong>${data.choferNombre} (#${data.numeroChofer})</strong> finalizó su turno con el móvil <strong>${data.vehiculoPatente}</strong>.
            </p>

            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; margin-bottom: 18px; font-size: 12px; color: #475569;">
              <div><strong>Inicio:</strong> ${fmtFecha(data.fechaInicio)} hs</div>
              <div><strong>Fin:</strong> ${fmtFecha(data.fechaFin)} hs</div>
              <div><strong>Viajes completados:</strong> ${data.totalViajes} · <strong>Km recorridos:</strong> ${data.kmTotalConectado.toFixed(1)} km (${data.kmConPasajero.toFixed(1)} km con pasajero)</div>
            </div>

            <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #1e293b;">
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9;">Bruto</td>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; font-weight: 700;">${fmt(data.bruto)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #475569;">30 % chofer</td>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; color: #b91c1c; font-weight: 600;">- ${fmt(data.comisionChofer30)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #475569;">20 % agencia (&lt; 20 km)</td>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; color: #b45309; font-weight: 600;">- ${fmt(data.comisionAgencia20)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #475569;">15 % agencia (&ge; 20 km)</td>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; color: #b45309; font-weight: 600;">- ${fmt(data.comisionAgencia15)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #475569;">Combustible</td>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; color: #be123c; font-weight: 600;">- ${fmt(data.combustible)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 2px solid #0f172a; color: #475569;">Otros gastos</td>
                <td style="padding: 8px 0; border-bottom: 2px solid #0f172a; text-align: right; color: #be123c; font-weight: 600;">- ${fmt(data.otrosGastos)}</td>
              </tr>
              <tr>
                <td style="padding: 12px 0 4px; font-size: 16px; font-weight: 800; color: #047857;">Auto</td>
                <td style="padding: 12px 0 4px; text-align: right; font-size: 18px; font-weight: 900; color: #047857;">${fmt(data.netoAuto)}</td>
              </tr>
            </table>

            <div style="margin-top: 18px; background: #f1f5f9; border-radius: 10px; padding: 12px 14px; font-size: 12px; color: #334155;">
              <strong>Medios de cobro del turno:</strong><br/>
              Efectivo: ${fmt(data.totalEfectivo)} · Transf. Agencia: ${fmt(data.totalTransferenciaAgencia)} · Transf. Propia Chofer: ${fmt(data.totalTransferenciaPropia)} · Cta. Cte.: ${fmt(data.totalCuentaCorriente)}
            </div>

            ${gastosHtml}
          </div>

          <div style="text-align: center; margin-top: 18px;">
            <p style="margin: 0; color: #94a3b8; font-size: 12px;">
              © ${new Date().getFullYear()} <strong>Remises Bruno</strong> · Notificación automática de cierre de turno
            </p>
          </div>
        </div>
      `,
    });

    if (error) {
      console.error('Error enviando email de cierre de turno al propietario:', error);
    }
  } catch (err) {
    console.error('No se pudo enviar email de cierre de turno al propietario:', err);
  }
}

export interface CierreCajaPropietarioEmailData {
  propietarioNombre: string;
  choferNombre: string;
  numeroChofer: string;
  vehiculoPatente: string;
  vehiculoModelo: string;
  fechaCierre: Date | string;
  cantidadViajes: number;
  totalRecaudado: number;
  comisionChofer: number;
  comisionAgencia: number;
  combustible: number;
  gananciaPropietario: number;
  totalEfectivoViajes: number;
  totalTransferenciaAgencia: number;
  totalTransferenciaPropia: number;
  totalCuentaCorrienteViajes: number;
  saldoNeto: number;
  saldoAFavorChofer: number;
  observaciones?: string | null;
}

export async function sendCierreCajaPropietarioEmail(
  to: string,
  data: CierreCajaPropietarioEmailData
): Promise<void> {
  const emailNorm = String(to || '').trim();
  if (!emailNorm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) return;
  if (!process.env.RESEND_API_KEY) {
    console.info(`[CierreCajaEmail] RESEND_API_KEY no configurada. Destinatario pendiente: ${emailNorm}`);
    return;
  }

  const fmt = (n: number) =>
    `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtFecha = (d: Date | string) =>
    new Date(d).toLocaleString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  try {
    const resend = getResendClient();
    const { error } = await resend.emails.send({
      from: getSender(),
      to: [emailNorm],
      subject: `Copia de Cierre de Caja ${data.vehiculoPatente} (${data.choferNombre}) — Remises Bruno`,
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 32px 18px;">
          <div style="background: linear-gradient(135deg, #064e3b 0%, #0f172a 100%); border-radius: 16px 16px 0 0; padding: 26px; text-align: center;">
            <img src="https://clientes.brunoremises.com.ar/LogoBruno.jpg" alt="Remises Bruno" width="68" height="68" style="display: block; margin: 0 auto 10px auto; border-radius: 14px; object-fit: cover;" />
            <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">Copia de Cierre de Caja</h1>
            <p style="margin: 6px 0 0; color: #a7f3d0; font-size: 13px;">Vehículo ${data.vehiculoPatente} · ${data.vehiculoModelo}</p>
          </div>

          <div style="background: #ffffff; border-radius: 0 0 16px 16px; padding: 28px 24px; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
            <p style="margin: 0 0 16px; color: #334155; font-size: 14px; line-height: 1.5;">
              Hola <strong>${data.propietarioNombre || 'Propietario'}</strong>, se registró un cierre de caja del chofer <strong>${data.choferNombre} (#${data.numeroChofer})</strong> con el móvil <strong>${data.vehiculoPatente}</strong>.
            </p>

            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; margin-bottom: 18px; font-size: 12px; color: #475569;">
              <div><strong>Fecha del cierre:</strong> ${fmtFecha(data.fechaCierre)} hs</div>
              <div><strong>Viajes liquidados:</strong> ${data.cantidadViajes}</div>
            </div>

            <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #1e293b;">
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9;">Total Recaudado (Bruto)</td>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; font-weight: 700;">${fmt(data.totalRecaudado)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #475569;">Comisión Chofer</td>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; color: #b91c1c; font-weight: 600;">- ${fmt(data.comisionChofer)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; color: #475569;">Comisión Agencia</td>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; color: #b45309; font-weight: 600;">- ${fmt(data.comisionAgencia)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 2px solid #0f172a; color: #475569;">Combustible</td>
                <td style="padding: 8px 0; border-bottom: 2px solid #0f172a; text-align: right; color: #be123c; font-weight: 600;">- ${fmt(data.combustible)}</td>
              </tr>
              <tr>
                <td style="padding: 12px 0 4px; font-size: 16px; font-weight: 800; color: #047857;">Ganancia Propietario</td>
                <td style="padding: 12px 0 4px; text-align: right; font-size: 18px; font-weight: 900; color: #047857;">${fmt(data.gananciaPropietario)}</td>
              </tr>
            </table>

            <div style="margin-top: 18px; background: #f1f5f9; border-radius: 10px; padding: 12px 14px; font-size: 12px; color: #334155;">
              <strong>Medios de cobro:</strong><br/>
              Efectivo: ${fmt(data.totalEfectivoViajes)} · Transf. Agencia: ${fmt(data.totalTransferenciaAgencia)} · Transf. Propia: ${fmt(data.totalTransferenciaPropia)} · Cta. Cte.: ${fmt(data.totalCuentaCorrienteViajes)}
            </div>

            ${data.observaciones ? `<p style="margin: 14px 0 0; font-size: 12px; color: #475569;"><strong>Observaciones:</strong> ${data.observaciones}</p>` : ''}
          </div>

          <div style="text-align: center; margin-top: 18px;">
            <p style="margin: 0; color: #94a3b8; font-size: 12px;">
              © ${new Date().getFullYear()} <strong>Remises Bruno</strong> · Copia automática de cierre de caja
            </p>
          </div>
        </div>
      `,
    });

    if (error) {
      console.error('Error enviando email de cierre de caja al propietario:', error);
    }
  } catch (err) {
    console.error('No se pudo enviar email de cierre de caja al propietario:', err);
  }
}

export function esEmailRealChofer(email?: string | null): boolean {
  const emailNorm = String(email || '').trim().toLowerCase();
  if (!emailNorm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) return false;
  if (/@bruno\.local$|@brunoremises\.com\.ar$|@cliente\.brunoremises\.local$|@cliente\.brunoremises\.com\.ar$/i.test(emailNorm)) {
    return false;
  }
  return true;
}

export interface ViajeAsignadoEmailData {
  choferNombre: string;
  asignadoPorRol: string;
  origen: string;
  destino: string;
  clienteNombre?: string | null;
  clienteTelefono?: string | null;
  fecha?: Date | string | null;
  precio?: number | null;
  esArt?: boolean;
  horaSalidaChofer?: string | null;
  horaTurno?: string | null;
  observaciones?: string | null;
}

export async function sendViajeAsignadoEmail(
  to: string,
  data: ViajeAsignadoEmailData
): Promise<boolean> {
  if (!esEmailRealChofer(to)) return false;
  const emailNorm = String(to).trim();

  if (!process.env.RESEND_API_KEY) {
    console.info(`[ViajeAsignadoEmail] RESEND_API_KEY no configurada. Destinatario: ${emailNorm}`);
    return false;
  }

  const esDuenio = data.asignadoPorRol === 'DUENIO';
  const origenTexto = esDuenio ? 'asignado por el dueño' : 'asignado por la coordinación';
  const tituloRol = esDuenio ? 'Viaje asignado por el Dueño' : 'Viaje asignado por la Coordinación';
  const fechaStr = data.fecha
    ? new Date(data.fecha).toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Inmediato';

  try {
    const resend = getResendClient();
    const { error } = await resend.emails.send({
      from: getSender(),
      to: [emailNorm],
      subject: `🚖 ${tituloRol} — Remises Bruno`,
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 32px 18px;">
          <div style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); border-radius: 16px 16px 0 0; padding: 26px; text-align: center;">
            <img src="https://clientes.brunoremises.com.ar/LogoBruno.jpg" alt="Remises Bruno" width="68" height="68" style="display: block; margin: 0 auto 10px auto; border-radius: 14px; object-fit: cover;" />
            <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">${tituloRol}</h1>
            <p style="margin: 6px 0 0; color: #94a3b8; font-size: 13px;">Remises Bruno · Aviso de Despacho</p>
          </div>

          <div style="background: #ffffff; border-radius: 0 0 16px 16px; padding: 28px 24px; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
            <p style="margin: 0 0 16px; color: #334155; font-size: 15px; line-height: 1.5;">
              Hola <strong>${data.choferNombre}</strong>, tenés un nuevo viaje <strong>${origenTexto}</strong>${data.esArt ? ' (ART / Empresa)' : ''}.
            </p>

            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; font-size: 14px; color: #1e293b; line-height: 1.7;">
              <div><strong>Pasajero:</strong> ${data.clienteNombre || 'Pasajero'}${data.clienteTelefono ? ` (${data.clienteTelefono})` : ''}</div>
              <div><strong>Origen:</strong> ${data.origen}</div>
              <div><strong>Destino:</strong> ${data.destino}</div>
              <div><strong>Fecha / Hora:</strong> ${fechaStr} hs</div>
              ${data.horaSalidaChofer ? `<div><strong>Salida Chofer:</strong> ${data.horaSalidaChofer} hs${data.horaTurno ? ` · Turno: ${data.horaTurno} hs` : ''}</div>` : ''}
              ${typeof data.precio === 'number' && data.precio > 0 ? `<div><strong>Tarifa estimada:</strong> $${Number(data.precio).toLocaleString('es-AR')}</div>` : ''}
              ${data.observaciones ? `<div><strong>Observaciones:</strong> ${data.observaciones}</div>` : ''}
            </div>

            <div style="text-align: center; margin-top: 24px;">
              <a href="https://choferes.brunoremises.com.ar/chofer/app" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 26px; border-radius: 10px; font-weight: 700; font-size: 14px;">
                Abrir App de Choferes
              </a>
            </div>
          </div>
        </div>
      `,
    });

    if (error) {
      console.error('Error enviando email de viaje asignado:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('No se pudo enviar email de viaje asignado:', err);
    return false;
  }
}

/**
 * Envía al pasajero el código de 6 dígitos para crear un PIN nuevo en la App de Clientes.
 */
export async function sendClientePinResetCode(to: string, nombre: string, codigo: string): Promise<void> {
  const resend = getResendClient();
  const nombreSeguro = String(nombre || 'Pasajero').replace(/[<>&"]/g, '');
  const { error } = await resend.emails.send({
    from: getSender(),
    to: [to],
    subject: `Tu código para crear un PIN nuevo: ${codigo}`,
    html: `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #f8fafc; padding: 32px 16px;">
        <div style="background: #ffffff; border-radius: 16px; padding: 32px 28px; box-shadow: 0 4px 24px rgba(0,0,0,0.08); text-align: center;">
          <img src="https://clientes.brunoremises.com.ar/LogoBruno.jpg" alt="Remises Bruno" width="72" height="72" style="display: block; margin: 0 auto 12px auto; border-radius: 14px;" />
          <h2 style="margin: 0 0 8px; color: #0f172a; font-size: 20px;">Hola ${nombreSeguro}</h2>
          <p style="margin: 0 0 20px; color: #475569; font-size: 15px; line-height: 1.5;">
            Pediste crear un PIN nuevo para entrar a la app de <strong>Remises Bruno</strong>. Ingresá este código en la app:
          </p>
          <div style="display: inline-block; background: #ecfdf5; border: 2px solid #10b981; border-radius: 12px; padding: 14px 28px; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #065f46;">
            ${codigo}
          </div>
          <p style="margin: 20px 0 0; color: #94a3b8; font-size: 13px; line-height: 1.5;">
            El código vence en 15 minutos. Si no lo pediste vos, ignorá este correo: tu PIN actual sigue funcionando.
          </p>
        </div>
      </div>
    `,
  });

  if (error) {
    console.error('Error enviando código de PIN a cliente:', error);
    throw new Error(`Error al enviar email: ${error.message}`);
  }
}

export interface ReporteProblemaClienteData {
  mensaje: string;
  cliente: { nombre: string; telefono?: string | null; email?: string | null; dni?: string | null };
  remiseria?: string | null;
  pantalla?: string | null;
  dispositivo?: string | null;
  viaje?: {
    id: string;
    estado: string;
    origen: string;
    destino: string;
    fecha: string;
    chofer?: string | null;
  } | null;
}

const escaparHtml = (t: unknown) =>
  String(t ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Reporte de un problema enviado por un pasajero desde la app.
 * Va a contacto@rzcore.dev (se puede cambiar con REPORTES_EMAIL). Si el correo falla,
 * el reporte queda igual en los registros del servidor.
 */
export async function sendReporteProblemaCliente(data: ReporteProblemaClienteData): Promise<boolean> {
  const destino = (process.env.REPORTES_EMAIL || 'contacto@rzcore.dev').trim();
  const resumen = `[Reporte pasajero] ${data.cliente.nombre} (${data.cliente.telefono || 's/tel'}): ${data.mensaje}`;
  console.log(resumen);

  const fila = (k: string, v: unknown) =>
    v ? `<tr><td style="padding:4px 12px 4px 0;color:#64748b;white-space:nowrap;vertical-align:top">${k}</td><td style="padding:4px 0;color:#0f172a">${escaparHtml(v)}</td></tr>` : '';

  try {
    const resend = getResendClient();
    await resend.emails.send({
      from: getSender(),
      to: [destino],
      ...(data.cliente.email ? { replyTo: data.cliente.email } : {}),
      subject: `Problema reportado por ${data.cliente.nombre}${data.remiseria ? ` — ${data.remiseria}` : ''}`,
      html: `
        <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:640px;margin:0 auto;padding:24px">
          <h2 style="margin:0 0 12px;color:#0f172a;font-size:18px">Problema reportado desde la app de pasajeros</h2>
          <div style="background:#f1f5f9;border-radius:12px;padding:16px;margin-bottom:16px;color:#0f172a;font-size:15px;line-height:1.5;white-space:pre-wrap">${escaparHtml(data.mensaje)}</div>
          <table style="font-size:14px;border-collapse:collapse">
            ${fila('Pasajero', data.cliente.nombre)}
            ${fila('Teléfono', data.cliente.telefono)}
            ${fila('Correo', data.cliente.email)}
            ${fila('DNI', data.cliente.dni)}
            ${fila('Remisería', data.remiseria)}
            ${fila('Pantalla', data.pantalla)}
            ${fila('Celular', data.dispositivo)}
            ${fila('Fecha', new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }))}
          </table>
          ${
            data.viaje
              ? `<h3 style="margin:20px 0 6px;color:#0f172a;font-size:15px">Último viaje</h3>
                 <table style="font-size:14px;border-collapse:collapse">
                   ${fila('Estado', data.viaje.estado)}
                   ${fila('Desde', data.viaje.origen)}
                   ${fila('Hasta', data.viaje.destino)}
                   ${fila('Pedido', data.viaje.fecha)}
                   ${fila('Chofer', data.viaje.chofer)}
                   ${fila('ID', data.viaje.id)}
                 </table>`
              : ''
          }
        </div>`,
    });
    return true;
  } catch (err) {
    console.warn('No se pudo enviar el reporte del pasajero por correo. ' + resumen, err);
    return false;
  }
}
