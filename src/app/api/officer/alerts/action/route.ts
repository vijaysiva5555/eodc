import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { requireRole } from '@/lib/session';
import { Licence } from '@/models/Licence';
import { ChatMessage } from '@/models/ChatMessage';
import { audit } from '@/lib/audit';
import { errorResponse, UserError } from '@/lib/files';
import { sendMail, mailConfigured } from '@/lib/notify';
import { fmtDate } from '@/lib/format';
import { RULES } from '@/lib/rules';

const day = 864e5;
// What the reminder asks for depends on the alert the officer sent it from.
function reminderFor(tab: string | undefined, l: any): { title: string; text: string } {
  const now = Date.now();
  if (tab === 'ic') return { title: 'Reminder: installation certificate overdue',
    text: `The installation certificate for ${l.scheme} licence ${l.licenceNo} was due on ${fmtDate(l.icDueOn)} and has not been received. Please submit it on the EODC Portal (licence page > Submit > Installation certificate).` };
  if (tab === 'eo') return { title: 'Reminder: EO period over, EODC not received',
    text: `The export obligation period for ${l.scheme} licence ${l.licenceNo} ended on ${fmtDate(l.eoEndsOn)} and the EODC has not been received. Please submit the EODC issued by DGFT on the EODC Portal (licence page > Submit > EODC). Failing this, action under the bond will be initiated.` };
  if (tab === 'bg') {
    const bgs = (l.bgs || []).filter((b: any) => +new Date(b.validTill) >= now && +new Date(b.validTill) <= now + RULES.bgAlertDays * day);
    const list = bgs.map((b: any) => `${b.bgNo} (${b.bank}) valid till ${fmtDate(b.validTill)}`).join('; ') || 'on this licence';
    return { title: 'Reminder: bank guarantee expiring',
      text: `The bank guarantee ${list} for ${l.scheme} licence ${l.licenceNo} is about to expire. Please get it extended before expiry and upload the extended BG on the EODC Portal (licence page > Submit > Other document).` };
  }
  if (tab === 'block') return { title: 'Reminder: EO block period due',
    text: `The first block of the export obligation for ${l.scheme} licence ${l.licenceNo} falls due on ${fmtDate(l.eoBlockDueOn)}. Please submit proof of the exports made so far on the EODC Portal (licence page > Submit > Other document).` };
  return { title: 'Reminder notice', text: `A document is pending against ${l.scheme} licence ${l.licenceNo}. Please log in to the EODC Portal and submit it.` };
}

export async function POST(req: Request) {
  const s = await requireRole('officer');
  if (!s) return Response.json({ error: 'Unauthorised' }, { status: 401 });
  try {
    const p = z.object({
      licenceNos: z.array(z.string()).min(1, 'Select at least one licence'), action: z.enum(['reminder', 'flag_scn']),
      tab: z.enum(['ic', 'eo', 'bg', 'block']).optional(),
    }).safeParse(await req.json());
    if (!p.success) throw new UserError(p.error.issues[0].message);
    await connectDB();
    const lics: any[] = await Licence.find({ licenceNo: { $in: p.data.licenceNos }, status: 'active' });
    let emailed = 0;
    for (const l of lics) {
      let sent = false;
      if (p.data.action === 'reminder') {
        const r = reminderFor(p.data.tab, l);
        l.letters.push({ kind: 'notice', title: r.title, body: r.text, letterNo: '', date: new Date(), uploadedBy: s.name, system: true });
        await l.save();
        // In the portal: posted to the licence's Messages, so the importer gets the unread badge and a "New message" item on Home
        await ChatMessage.create({ licenceNo: l.licenceNo, iec: l.iec, from: 'officer', senderId: s.sub, senderName: s.name, text: `${r.title}\n\n${r.text}` });
        sent = await sendMail(null, `${r.title}: licence ${l.licenceNo}`, `Dear ${l.partyName},\n\n${r.text}`, l.iec);
        if (sent) emailed++;
      } else if (!l.adjudication?.scn?.no) {
        l.scnFlagged = true; await l.save();
      }
      await audit(s, `alert_${p.data.action}`, l.licenceNo, p.data.action === 'reminder' ? { emailed: sent } : undefined);
    }
    return Response.json({ updated: lics.length, emailed, mailConfigured: mailConfigured() });
  } catch (e) { return errorResponse(e); }
}
