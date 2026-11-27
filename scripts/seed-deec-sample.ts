// Adds sample DEEC / Advance Authorisation licences for the demo importer Aarav Textiles (IEC ABCDE1234F),
// one in each stage, with their e-Bond / e-BG PDFs, submissions and a chat message.
// Leaves all other data alone and skips licences that already exist.
//   npm run seed:deec            add the sample licences
//   npm run seed:deec -- --remove   delete them again (licences, their submissions, chat and files)
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import mongoose from 'mongoose';
import { connectDB } from '../src/lib/db';
import { Licence } from '../src/models/Licence';
import { Submission } from '../src/models/Submission';
import { ChatMessage } from '../src/models/ChatMessage';
import { Importer } from '../src/models/Importer';
import { Counter } from '../src/models/Counter';
import { deriveDates } from '../src/lib/rules';
import { makePdf } from '../src/lib/samplepdf';
import { putFile, deleteFile } from '../src/lib/storage';

const IEC = 'ABCDE1234F';
const d = (s: string) => new Date(s);
const OFFICE = 'DGFT RA, Surat';

type BG = { no: string; amount: number; validTill: string; bank: string; branch: string; address?: string; email?: string };
type Sample = { no: string; licDate: string; duty: number; bondNo: string; bondDate: string; bondAmt: number; stage: string; bg?: BG; addedToday?: boolean; closed?: { on: string; by: string } };

// Today is assumed to be late 2026; the DEEC export obligation period is 18 months from the licence date.
const SAMPLES: Sample[] = [
  // EO running, BG valid for a year; bank address and e-mail already on file
  { no: '0310046101', licDate: '2026-05-14', duty: 1850000, bondNo: 'EB/2026/00233', bondDate: '2026-05-22', bondAmt: 2000000, stage: 'eo_running',
    bg: { no: 'BG/2026/8102', amount: 277500, validTill: '2027-11-30', bank: 'State Bank of India', branch: 'Ring Road, Surat', address: 'State Bank of India, Ring Road Branch, Surat 395002', email: 'sbi.ringroad@sbi.co.in' } },
  // EO running, BG expires within 30 days (shows on the officer's "BG expiring" alert); bank contact only in the e-BG PDF
  { no: '0310046102', licDate: '2025-09-08', duty: 1240000, bondNo: 'EB/2025/00718', bondDate: '2025-09-16', bondAmt: 1400000, stage: 'eo_running',
    bg: { no: 'BG/2025/6630', amount: 186000, validTill: '2026-12-18', bank: 'Bank of Baroda', branch: 'Athwalines, Surat' } },
  // EO period over, EODC submitted and waiting in the officer's inbox
  { no: '0310046103', licDate: '2025-03-20', duty: 2075000, bondNo: 'EB/2025/00241', bondDate: '2025-03-28', bondAmt: 2300000, stage: 'eodc_received' },
  // EODC submitted, query raised by the EODC cell; the importer has to reply
  { no: '0310046104', licDate: '2025-01-15', duty: 965000, bondNo: 'EB/2025/00052', bondDate: '2025-01-23', bondAmt: 1100000, stage: 'query_raised',
    bg: { no: 'BG/2025/5104', amount: 145000, validTill: '2027-01-22', bank: 'HDFC Bank', branch: 'Adajan, Surat' } },
  // EO period over, no EODC: defaulter (shows on the "EO expired, no EODC" alert)
  { no: '0310046105', licDate: '2024-11-05', duty: 1560000, bondNo: 'EB/2024/00890', bondDate: '2024-11-13', bondAmt: 1700000, stage: 'defaulter' },
  // EODC accepted, licence closed
  { no: '0310046106', licDate: '2024-06-12', duty: 780000, bondNo: 'EB/2024/00411', bondDate: '2024-06-20', bondAmt: 900000, stage: 'closed', closed: { on: '2026-03-20', by: 'A. Khan, Supdt.' } },
  // Added today (stage "new"; moves to EO running after a day)
  { no: '0310046107', licDate: '2026-11-10', duty: 1320000, bondNo: 'EB/2026/00402', bondDate: '2026-11-18', bondAmt: 1500000, stage: 'new', addedToday: true },
];
const NOS = SAMPLES.map((s) => s.no);

async function remove() {
  const lics: any[] = await Licence.find({ licenceNo: { $in: NOS }, iec: IEC }).select('attachments').lean();
  const subs: any[] = await Submission.find({ licenceNo: { $in: NOS }, iec: IEC }).select('filePath').lean();
  const files = [...lics.flatMap((l) => (l.attachments || []).map((a: any) => a.path)), ...subs.map((s) => s.filePath)].filter(Boolean);
  for (const f of files) { try { await deleteFile(f); } catch { /* already gone */ } }
  const [l, s, c] = await Promise.all([
    Licence.deleteMany({ licenceNo: { $in: NOS }, iec: IEC }),
    Submission.deleteMany({ licenceNo: { $in: NOS }, iec: IEC }),
    ChatMessage.deleteMany({ licenceNo: { $in: NOS }, iec: IEC }),
  ]);
  console.log(`Removed ${l.deletedCount} licences, ${s.deletedCount} submissions, ${c.deletedCount} chat messages, ${files.length} files.`);
}

// Acknowledgement numbers come from the same counters as real submissions, so they never clash.
// If a counter is missing, start it after the highest number already used.
async function ack(type: 'EODC' | 'MS') {
  const code = type === 'EODC' ? 'EO' : 'MS';
  const year = new Date().getFullYear();
  const prefix = `EODC/${code}/${year}/`;
  const last: any = await Submission.findOne({ ackNo: { $regex: `^${prefix}` } }).sort({ ackNo: -1 }).select('ackNo').lean();
  const used = last ? Number(last.ackNo.slice(prefix.length)) : 0;
  await Counter.updateOne({ _id: `ack:${type}:${year}` }, { $max: { seq: used } }, { upsert: true });
  const c: any = await Counter.findOneAndUpdate({ _id: `ack:${type}:${year}` }, { $inc: { seq: 1 } }, { new: true });
  return `${prefix}${String(c.seq).padStart(5, '0')}`;
}

async function add() {
  const imp: any = await Importer.findOne({ iec: IEC }).lean();
  if (!imp) throw new Error(`Importer ${IEC} not found. Run the main seed first.`);
  const have = new Set((await Licence.find({ licenceNo: { $in: NOS } }).select('licenceNo').lean()).map((l: any) => l.licenceNo));
  const pdf = async (rel: string, lines: string[]) => { await putFile(rel, makePdf(lines)); return rel; };
  let added = 0;

  for (const x of SAMPLES) {
    if (have.has(x.no)) { console.log(`skip ${x.no} (already exists)`); continue; }
    const base = `licences/${x.no}`;
    const dd = deriveDates('DEEC', d(x.licDate), d(x.bondDate));
    const created = x.addedToday ? new Date() : d(x.bondDate);
    const attachments: any[] = [
      { fileName: `Licence_${x.no}.pdf`, docType: 'DGFT licence', pages: 1, uploadedBy: 'P. Nair, DA', path: await pdf(`${base}/licence.pdf`, [
        'ADVANCE AUTHORISATION', `Authorisation No: ${x.no}`, `Authorisation Date: ${x.licDate}`, `IEC: ${IEC}`, `Name of the Licensee: ${imp.name}`,
        `Duty Saved: Rs ${x.duty}`, `Export Validity: ${dd.eoEndsOn.toISOString().slice(0, 10)}`, `Issued by: ${OFFICE}`]) },
      { fileName: `eBond_${x.bondNo.replace(/\//g, '-')}.pdf`, docType: 'e-Bond', pages: 1, uploadedBy: 'P. Nair, DA', path: await pdf(`${base}/ebond.pdf`, [
        'e-Bond (ICEGATE)', `Bond No: ${x.bondNo}`, `Bond Date: ${x.bondDate}`, `Bond Amount: Rs ${x.bondAmt}`, `IEC: ${IEC}`, 'Executed at: Customs Station', `Email: ${imp.email}`]) },
    ];
    if (x.bg) attachments.push({ fileName: `eBG_${x.bg.no.split('/').pop()}.pdf`, docType: 'e-BG', pages: 1, uploadedBy: 'P. Nair, DA', path: await pdf(`${base}/ebg.pdf`, [
      'BANK GUARANTEE (e-BG)', `BG No: ${x.bg.no}`, `BG Amount: Rs ${x.bg.amount}`, `Valid till: ${x.bg.validTill}`, `Bank: ${x.bg.bank}`,
      `Branch Address: ${x.bg.bank}, ${x.bg.branch} 395001`, `Email: ${x.bg.bank.split(' ')[0].toLowerCase()}.surat@example-bank.in`]) });
    attachments.forEach((a) => { a.uploadedAt = created; });

    const doc: any = {
      licenceNo: x.no, scheme: 'DEEC', licenceDate: d(x.licDate), iec: IEC, partyName: imp.name, issuingOffice: OFFICE,
      dutySaved: x.duty, eoEndsOn: dd.eoEndsOn, bondDate: d(x.bondDate), stage: x.stage, status: x.closed ? 'closed' : 'active',
      bonds: [{ bondNo: x.bondNo, bondDate: d(x.bondDate), amount: x.bondAmt, executedAt: 'Customs Station', status: x.closed ? 'Cancelled' : 'Live' }],
      bgs: x.bg ? [{ bgNo: x.bg.no, bank: x.bg.bank, branch: x.bg.branch, amount: x.bg.amount, validTill: d(x.bg.validTill), linkedBond: x.bondNo,
        ...(x.bg.address ? { bankAddress: x.bg.address } : {}), ...(x.bg.email ? { bankEmail: x.bg.email } : {}) }] : [],
      attachments,
    };
    if (x.stage === 'defaulter') doc.letters = [{ kind: 'alert', title: 'EO period over, EODC not received', date: d('2026-05-20'), uploadedBy: 'S. Iyer, DA', system: true,
      path: await pdf(`${base}/alert1.pdf`, ['ALERT', `Licence ${x.no}`, 'Export obligation period is over and the EODC has not been received.']) }];

    // submissions that go with the stage
    const sub = async (o: any) => Submission.collection.insertOne({
      iec: IEC, partyName: imp.name, licenceNo: x.no, fileSize: 1200000, status: 'received', assignedTo: '',
      filePath: await pdf(`submissions/sample_${x.no}_${o.type}.pdf`, [`${o.type} ${o.ackNo}`, `Licence ${x.no}`]),
      updatedAt: o.createdAt, ...o,
    });
    if (x.stage === 'eodc_received')
      await sub({ ackNo: await ack('EODC'), type: 'EODC', details: { eodcNo: `EODC/SRT/${x.no.slice(-4)}/2026`, eodcDate: '2026-11-12' }, fileName: `EODC_${x.no}.pdf`, createdAt: d('2026-11-18T06:30:00Z'), assignedTo: 'pnair' });
    if (x.stage === 'query_raised')
      await sub({ ackNo: await ack('EODC'), type: 'EODC', details: { eodcNo: `EODC/SRT/${x.no.slice(-4)}/2026`, eodcDate: '2026-10-20' }, fileName: `EODC_${x.no}.pdf`, createdAt: d('2026-10-28T09:15:00Z'),
        status: 'query_raised', assignedTo: 'akhan',
        query: { text: 'The export shipping bills listed in the EODC do not match the quantity in the authorisation. Please upload the DGFT redemption letter and the shipping bill summary.', raisedOn: d('2026-11-12'), replyBy: d('2026-12-03'), raisedBy: 'A. Khan, Supdt.' } });
    if (x.closed) {
      const a = await ack('EODC');
      await sub({ ackNo: a, type: 'EODC', details: { eodcNo: `EODC/SRT/${x.no.slice(-4)}/2026`, eodcDate: '2026-02-25' }, fileName: `EODC_${x.no}.pdf`, createdAt: d('2026-03-02T05:00:00Z'),
        status: 'action_over', assignedTo: 'akhan', action: { by: x.closed.by, on: d(x.closed.on), remarks: 'EODC verified; bond cancelled and BG released', eOfficeRef: `DEEC/2026/${a.slice(-4)}` } });
      Object.assign(doc, { closedOn: d(x.closed.on), closedBy: x.closed.by, closingAckNo: a });
    }
    if (x.no === '0310046101')
      await sub({ ackNo: await ack('MS'), type: 'MS', details: { docDate: '2026-09-03', notes: 'Request to add an export port (Hazira) to the authorisation' }, fileName: 'letter_port.pdf', createdAt: d('2026-09-04T07:00:00Z'),
        status: 'action_over', assignedTo: 'siyer', action: { by: 'S. Iyer, DA', on: d('2026-09-09'), remarks: 'Noted; DGFT amendment copy placed on file', eOfficeRef: `MS/2026/${x.no.slice(-3)}` } });

    const valid = new Licence(doc).toObject(); // casts and checks against the schema
    await Licence.collection.insertOne({ ...valid, createdAt: created, updatedAt: created });

    if (x.stage === 'query_raised') {
      await ChatMessage.collection.insertMany([
        { licenceNo: x.no, iec: IEC, from: 'officer', senderId: 'akhan', senderName: 'A. Khan, Supdt.', text: 'We have raised a query on your EODC. Please reply with the DGFT redemption letter before 3 December.', createdAt: d('2026-11-12T10:05:00Z'), updatedAt: d('2026-11-12T10:05:00Z'), readAt: d('2026-11-12T12:40:00Z') },
        { licenceNo: x.no, iec: IEC, from: 'importer', senderId: IEC, senderName: imp.name, text: 'Noted. The redemption letter is with DGFT; we expect it next week.', createdAt: d('2026-11-13T05:20:00Z'), updatedAt: d('2026-11-13T05:20:00Z'), readAt: d('2026-11-13T06:00:00Z') },
        { licenceNo: x.no, iec: IEC, from: 'officer', senderId: 'akhan', senderName: 'A. Khan, Supdt.', text: 'Thank you. You can upload it from the Submissions page once you have it.', createdAt: d('2026-11-24T09:30:00Z'), updatedAt: d('2026-11-24T09:30:00Z') },
      ]);
    }
    added++;
    console.log(`added ${x.no}  ${x.stage}`);
  }
  console.log(`Done: ${added} DEEC licences added for ${imp.name} (${IEC}).`);
}

(async () => {
  await connectDB();
  if (process.argv.includes('--remove')) await remove(); else await add();
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
