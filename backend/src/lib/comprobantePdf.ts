import fs from 'fs';
import path from 'path';

export interface DatosComprobantePdf {
  codigo: string;
  fechaStr: string;
  estadoLabel: string;
  estadoRaw: string;
  origen: string;
  destino: string;
  chofer?: string | null;
  vehiculo?: string | null;
  metodoPago?: string | null;
  espera?: string | null;
  cargoCancelacion?: string | null;
  total: string;
}

let cachedLogoDataUri: string | null | undefined;

function getLogoDataUri(): string | null {
  if (cachedLogoDataUri !== undefined) return cachedLogoDataUri;
  const candidates = [
    path.resolve(__dirname, '../../assets/isologo-bruno.png'),
    path.resolve(process.cwd(), 'assets/isologo-bruno.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const b64 = fs.readFileSync(p).toString('base64');
      cachedLogoDataUri = `data:image/png;base64,${b64}`;
      return cachedLogoDataUri;
    }
  }
  cachedLogoDataUri = null;
  return null;
}

export async function generarComprobanteViajePdfBuffer(datos: DatosComprobantePdf): Promise<Buffer> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;

  // Barra superior de marca (carmesí Remises Bruno)
  doc.setFillColor(169, 29, 34);
  doc.rect(0, 0, pageWidth, 3, 'F');

  // Masthead: Isologo + Marca + Nro de comprobante
  const logoUri = getLogoDataUri();
  if (logoUri) {
    doc.addImage(logoUri, 'PNG', margin, 13, 15, 15);
  }

  const brandX = logoUri ? margin + 19 : margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('Remises Bruno', brandX, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Servicio de traslados · Chivilcoy', brandX, 26);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(169, 29, 34);
  doc.text('Comprobante de viaje', pageWidth - margin, 18.5, { align: 'right' });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`#${datos.codigo}`, pageWidth - margin, 26, { align: 'right' });

  // Separador
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.line(margin, 35, pageWidth - margin, 35);

  // Fila de estado + fecha
  let y = 43;
  const esCompletado = datos.estadoRaw === 'COMPLETADO';
  const esAlerta = datos.estadoRaw === 'CANCELADO' || datos.estadoRaw === 'IMPAGO';
  const pillFill: [number, number, number] = esCompletado
    ? [236, 253, 245]
    : esAlerta
      ? [255, 241, 242]
      : [241, 245, 249];
  const pillText: [number, number, number] = esCompletado
    ? [4, 120, 87]
    : esAlerta
      ? [190, 18, 60]
      : [51, 65, 85];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const pillW = doc.getTextWidth(datos.estadoLabel) + 9;
  doc.setFillColor(...pillFill);
  doc.roundedRect(margin, y - 5, pillW, 7.5, 2, 2, 'F');
  doc.setTextColor(...pillText);
  doc.text(datos.estadoLabel, margin + 4.5, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(datos.fechaStr, pageWidth - margin, y, { align: 'right' });

  // Tarjeta de recorrido (Origen -> Destino)
  y += 10;
  const textMaxW = contentWidth - 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  const origenLines = doc.splitTextToSize(datos.origen, textMaxW);
  const destinoLines = doc.splitTextToSize(datos.destino, textMaxW);

  const origenH = 5 + origenLines.length * 5.2;
  const destinoH = 5 + destinoLines.length * 5.2;
  const cardPad = 7;
  const gapBetween = 6;
  const cardH = cardPad * 2 + origenH + gapBetween + destinoH;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, cardH, 3, 3, 'FD');

  const dotX = margin + 7;
  const textX = margin + 13;
  const origenDotY = y + cardPad + 4.5;
  const destinoDotY = y + cardPad + origenH + gapBetween + 4.5;

  // Línea conectora entre Origen y Destino
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.5);
  doc.line(dotX, origenDotY + 2.5, dotX, destinoDotY - 2.5);

  // Origen
  doc.setFillColor(169, 29, 34);
  doc.circle(dotX, origenDotY, 1.7, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Origen', textX, y + cardPad + 2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(origenLines, textX, y + cardPad + 7);

  // Destino
  doc.setFillColor(15, 23, 42);
  doc.circle(dotX, destinoDotY, 1.7, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Destino', textX, y + cardPad + origenH + gapBetween + 2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(destinoLines, textX, y + cardPad + origenH + gapBetween + 7);

  y += cardH + 12;

  // Tabla de detalles
  const detalles: Array<[string, string]> = [];
  if (datos.chofer) detalles.push(['Chofer asignado', datos.chofer]);
  if (datos.vehiculo) detalles.push(['Vehículo', datos.vehiculo]);
  if (datos.metodoPago) detalles.push(['Método de pago', datos.metodoPago]);
  if (datos.espera) detalles.push(['Tiempo de espera', datos.espera]);
  if (datos.cargoCancelacion) detalles.push(['Cargo por cancelación', datos.cargoCancelacion]);

  if (detalles.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Detalle del servicio', margin, y);
    y += 5;

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, y, pageWidth - margin, y);
    y += 7;

    for (const [label, val] of detalles) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(100, 116, 139);
      doc.text(label, margin, y);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      const valLines = doc.splitTextToSize(val, contentWidth - 52);
      doc.text(valLines, pageWidth - margin, y, { align: 'right' });

      y += Math.max(1, valLines.length) * 5.5 + 3.5;
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, y - 2, pageWidth - margin, y - 2);
      y += 2;
    }
    y += 4;
  }

  // Caja destacada del Total
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(margin, y, contentWidth, 18, 3, 3, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(203, 213, 225);
  doc.text('Total del viaje', margin + 7, y + 11.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  doc.text(datos.total, pageWidth - margin - 7, y + 11.8, { align: 'right' });

  // Pie de página
  const footerY = pageHeight - 18;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(margin, footerY - 6, pageWidth - margin, footerY - 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Comprobante informativo, no válido como factura.', margin, footerY);
  doc.text('Remises Bruno · Tel. 2346-427637 / 2346-433000', pageWidth - margin, footerY, { align: 'right' });

  return Buffer.from(doc.output('arraybuffer'));
}
