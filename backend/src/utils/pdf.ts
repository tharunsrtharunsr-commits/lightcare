import PDFDocument from 'pdfkit';

export interface MedicationItem {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
}

export interface PrescriptionPdfData {
  prescriptionId: string;
  version: number;
  issuedAt: string;
  patientName: string;
  patientId: string;
  doctorName: string;
  doctorRegNo: string;
  doctorQualifications: string;
  specialization: string;
  diagnosis: string;
  medications: MedicationItem[];
  instructions?: string | null;
  followUpDate?: string | null;
  digitalSignature: string;
}

export async function generatePrescriptionPdfBuffer(data: PrescriptionPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fillColor('#0F4C81').fontSize(20).text('LightCare Digital Telemedicine', { align: 'left' });
    doc.fillColor('#0D9488').fontSize(10).text('Verified Rural & Urban Healthcare Network - Mangaluru, Karnataka');
    doc.moveDown(0.5);
    doc.strokeColor('#CBD5E1').lineWidth(1).moveTo(48, doc.y).lineTo(547, doc.y).stroke();
    doc.moveDown(0.8);

    // Prescription Meta
    doc.fillColor('#0B1F3A').fontSize(13).text(`Digital Prescription (Version ${data.version})`, { underline: false });
    doc.fontSize(9.5).fillColor('#475569').text(`Prescription ID: ${data.prescriptionId}`);
    doc.text(`Consultation Date: ${new Date(data.issuedAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}`);
    doc.moveDown(0.8);

    // Doctor & Patient Columns
    const startY = doc.y;
    doc.fillColor('#0B1F3A').fontSize(11).text('Doctor Details', 48, startY);
    doc.fontSize(9.5).fillColor('#334155')
      .text(data.doctorName, 48)
      .text(`${data.doctorQualifications} (${data.specialization})`, 48)
      .text(`Reg No: ${data.doctorRegNo}`, 48);

    doc.fillColor('#0B1F3A').fontSize(11).text('Patient Details', 310, startY);
    doc.fontSize(9.5).fillColor('#334155')
      .text(data.patientName, 310)
      .text(`Patient ID: ${data.patientId.slice(0, 8).toUpperCase()}`, 310);

    doc.y = Math.max(doc.y, startY + 60);
    doc.moveDown(0.8);

    // Diagnosis
    doc.fillColor('#0F4C81').fontSize(11).text('Clinical Assessment / Diagnosis', 48);
    doc.fillColor('#0B1F3A').fontSize(10.5).text(data.diagnosis, 48);
    doc.moveDown(0.8);

    // Medications Table
    doc.fillColor('#0F4C81').fontSize(11).text('Prescribed Medications (Rx)', 48);
    doc.moveDown(0.4);

    data.medications.forEach((med, idx) => {
      doc.fillColor('#0B1F3A').fontSize(10.5).text(`${idx + 1}. ${med.name}`, 52);
      doc.fillColor('#475569').fontSize(9.5).text(
        `Dosage: ${med.dosage}  |  Frequency: ${med.frequency}  |  Duration: ${med.duration}`,
        64
      );
      doc.moveDown(0.35);
    });

    if (data.instructions) {
      doc.moveDown(0.4);
      doc.fillColor('#0F4C81').fontSize(11).text('Additional Medical Instructions', 48);
      doc.fillColor('#334155').fontSize(10).text(data.instructions, 48);
    }

    if (data.followUpDate) {
      doc.moveDown(0.6);
      doc.fillColor('#0D9488').fontSize(10.5).text(`Recommended Follow-Up Date: ${data.followUpDate}`, 48);
    }

    doc.moveDown(1.5);
    doc.strokeColor('#E2E8F0').lineWidth(1).moveTo(48, doc.y).lineTo(547, doc.y).stroke();
    doc.moveDown(0.6);
    doc.fillColor('#0B1F3A').fontSize(10).text(`Digitally Approved & Signed By: ${data.digitalSignature}`, 48);
    doc.fillColor('#64748B').fontSize(8.5).text(
      'Note: LightCare is not an emergency medical service. In case of chest pain, breathlessness, or severe emergency, dial 108/112 or visit the nearest hospital.',
      48
    );

    doc.end();
  });
}
