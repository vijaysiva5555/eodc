import Link from 'next/link';
import { notFound } from 'next/navigation';
import Shell from '@/components/Shell';
import ChatPanel from '@/components/ChatPanel';
import DataTable from '@/components/DataTable';
import { needImporter } from '@/lib/guard';
import { Licence } from '@/models/Licence';
import { Importer } from '@/models/Importer';
import { Submission } from '@/models/Submission';
import { ChatMessage } from '@/models/ChatMessage';
import { fmtDate, fmtDay, rs, SUB_STATUS } from '@/lib/format';
import { time, type SortVal } from '@/lib/sort';
import { msCell } from '@/lib/msdoc';
import { importerStatus, importerStatusWarn } from '@/lib/rules';

// The importer sees the same tabs as the officer licence page, read-only: no edit forms, uploads or actions.
// Officer-only details (correction log, assigned officer, e-Office references) are left out.
const GROUPS = [
  { title: 'Licence information', tabs: [['details', 'Licence details'], ['bond', 'Bond and BG'], ['attachments', 'Attachments']] },
  { title: 'Your submissions', tabs: [['eodc', 'IC and EODC'], ['dl', 'DL and other']] },
  { title: 'From the EODC cell', tabs: [['letters', 'Alerts and notices'], ['adjudication', 'Adjudication']] },
  { title: 'Conversation', tabs: [['chat', 'Messages']] },
] as const;
const TABS = GROUPS.flatMap((g) => g.tabs.map((t) => t[0] as string));
const file = (p?: string, dl = false) => `/api/files?p=${encodeURIComponent(p || '')}${dl ? '&dl=1' : ''}`;
const h3 = { fontFamily: 'inherit', fontSize: '1.1rem' } as const;

export default async function ImporterLicence({ params, searchParams }: { params: { no: string }; searchParams: { tab?: string } }) {
  const s = await needImporter();
  const l: any = await Licence.findOne({ licenceNo: params.no, iec: s.iec }).lean();
  if (!l) notFound();
  const [imp, subs, unread]: [any, any[], number] = await Promise.all([
    Importer.findOne({ iec: s.iec }).lean(),
    Submission.find({ licenceNo: l.licenceNo, iec: s.iec }).sort({ createdAt: 1 }).lean(),
    ChatMessage.countDocuments({ licenceNo: l.licenceNo, iec: s.iec, from: 'officer', readAt: null }),
  ]);
  const tab = TABS.includes(searchParams.tab || '') ? searchParams.tab! : 'details';
  const no = l.licenceNo; const slug = l.scheme.toLowerCase(); const adj = l.adjudication || {};
  const closed = l.status === 'closed'; const epcg = l.scheme === 'EPCG';
  const base = `/importer/licence/${no}/submit`;
  const badge = l.stage === 'ic_pending' && l.icDueOn ? `IC pending · due ${fmtDate(l.icDueOn)}` : closed && l.closedOn ? `Closed · ${fmtDate(l.closedOn)}` : importerStatus(l);

  // One sortable table per submission type; cell() gives the second column and its sort value.
  const subTable = (type: string, cols: string[], cell: (x: any) => [React.ReactNode, SortVal]) => (
    <DataTable columns={cols.map((label) => ({ label }))} empty="Nothing submitted yet."
      rows={subs.filter((x) => x.type === type).map((x) => ({
        key: String(x._id),
        cells: [x.ackNo, cell(x)[0], fmtDay(x.createdAt), <>{x.status === 'action_over' ? `Action over · ${fmtDate(x.action?.on)}` : SUB_STATUS[x.status]}
          {x.filePath && <> · <a href={file(x.filePath)} target="_blank">View</a></>}</>],
        sort: [x.ackNo, cell(x)[1], time(x.createdAt), SUB_STATUS[x.status]],
        cellClass: ['', '', '', x.status === 'query_raised' ? 'warn' : ''],
      }))} />
  );
  const queries = (type: string) => subs.filter((x) => x.type === type && x.status === 'query_raised' && x.query?.text).map((x) => (
    <p className="attn" key={String(x._id)}><b>Query on {x.ackNo} · raised {fmtDate(x.query.raisedOn)}{x.query.raisedBy ? ` by ${x.query.raisedBy}` : ''}</b><br />
      {x.query.text}{x.query.replyBy && <> Reply by {fmtDate(x.query.replyBy)}.</>}</p>
  ));

  return (
    <Shell s={s}>
      <div className="crumb"><Link href="/importer">Home</Link> › <Link href={`/importer/${slug}`}>{l.scheme}</Link> › {no}</div>
      <div className="hdr"><h2>{l.scheme} licence {no}</h2><span className={`badge ${importerStatusWarn(l) ? 'warn' : closed ? 'dark' : ''}`}>{badge}</span></div>

      {closed ? <p className="note">This licence is closed. No further documents can be submitted.</p>
        : <div className="submitbar"><span className="note">Submit:</span>
          {epcg && <Link className="btn" href={`${base}/ic`}>Installation certificate</Link>}
          <Link className="btn" href={`${base}/eodc`}>EODC</Link>
          <Link className="btn" href={`${base}/dl`}>Deficiency letter</Link>
          <Link className="btn ghost" href={`${base}/ms`}>Other document</Link></div>}

      <div className="row" style={{ marginBottom: 14, alignItems: 'flex-start' }}>
        {GROUPS.map((g) => <div className="group" key={g.title}><small>{g.title}</small><div className="chips">{g.tabs.map(([k, label]) => (
          <Link key={k} className="chip" href={`/importer/licence/${no}?tab=${k}`} aria-current={tab === k ? 'page' : undefined}>
            {k === 'eodc' && !epcg ? 'EODC' : label}{k === 'chat' && unread > 0 && tab !== 'chat' && <span className="count" aria-label={`${unread} unread`}>{unread}</span>}</Link>))}</div></div>)}
      </div>

      {tab === 'details' && <div className="split" style={{ gridTemplateColumns: '1.4fr 1fr' }}>
        <table className="grid"><thead><tr><th>Licence field</th><th>Value</th></tr></thead><tbody>
          <tr><td>Licence no. / date</td><td>{no} · {fmtDate(l.licenceDate)}</td></tr>
          <tr><td>Scheme</td><td>{epcg ? 'EPCG' : 'DEEC / Advance Authorisation'}</td></tr>
          <tr><td>Party</td><td>{l.partyName}</td></tr>
          <tr><td>Issuing office</td><td>{l.issuingOffice || '–'}</td></tr>
          <tr><td>Duty saved</td><td>{rs(l.dutySaved)}</td></tr>
          {l.eoMultiple && <tr><td>EO ({l.eoMultiple} × duty saved)</td><td>{rs(l.eoAmount)}</td></tr>}
          <tr><td>EO period ends</td><td>{fmtDate(l.eoEndsOn)}</td></tr>
          {l.icDueOn && <tr><td>IC due</td><td>{fmtDate(l.icDueOn)}</td></tr>}
          {l.eoBlockDueOn && <tr><td>EO block due</td><td>{fmtDate(l.eoBlockDueOn)}</td></tr>}
          {closed && <tr><td>Closed on</td><td>{fmtDate(l.closedOn)}{l.closingAckNo ? ` · against ${l.closingAckNo}` : ''}</td></tr>}
        </tbody></table>
        <div className="card"><h3 style={{ fontFamily: 'inherit', fontSize: '1.2rem' }}>Your contact details</h3>
          <div><b>IEC</b> {s.iec}</div><div><b>Address</b> {imp?.address || '–'}</div><div><b>Email</b> {imp?.email || '–'}</div>
          <div><b>Alternative email</b> {imp?.altEmail || '–'}</div><div><b>Mobile</b> {imp?.mobile || '–'}</div>
          <p className="note">These details are read from your documents and cannot be edited here. If something is wrong, ask the EODC cell to correct it in <Link href={`/importer/licence/${no}?tab=chat`}>Messages</Link>.</p></div>
      </div>}

      {tab === 'bond' && <div className="grid2">
        <div className="card"><h3 style={{ fontFamily: 'inherit' }}>Bond</h3>{l.bonds.length ? l.bonds.map((b: any, i: number) => <div key={i} style={{ marginBottom: 12 }}>
          <div><b>Bond no.</b> {b.bondNo}</div><div><b>Bond date</b> {fmtDate(b.bondDate)}</div><div><b>Bond amount</b> {rs(b.amount)}</div>
          <div><b>Executed at</b> {b.executedAt || '–'}</div><div><b>Status</b> {b.status}</div></div>) : <p className="note">No bond on this licence.</p>}</div>
        <div className="card"><h3 style={{ fontFamily: 'inherit' }}>Bank guarantee</h3>{l.bgs.length ? l.bgs.map((g: any, i: number) => <div key={i} style={{ marginBottom: 12 }}>
          <div><b>BG no.</b> {g.bgNo}</div><div><b>Bank</b> {g.bank}{g.branch ? `, ${g.branch} branch` : ''}</div><div><b>BG amount</b> {rs(g.amount)}</div>
          <div><b>Valid till</b> {fmtDate(g.validTill)}</div><div><b>Linked e-Bond</b> {g.linkedBond || '–'}</div>
          <div><b>Bank address</b> {g.bankAddress || '–'}</div><div><b>Bank email</b> {g.bankEmail || '–'}</div></div>) : <p className="note">No BG on this licence.</p>}</div>
      </div>}

      {tab === 'attachments' && <>
        <DataTable columns={[{ label: 'File' }, { label: 'Document' }, { label: 'Pages', align: 'r' }, { label: 'Date' }, { label: 'Open', sortable: false }]} empty="No attachments."
          rows={l.attachments.map((a: any, i: number) => ({
            key: String(i),
            cells: [a.fileName, a.docType, a.pages, fmtDay(a.uploadedAt), a.path ? <><a href={file(a.path)} target="_blank">View</a> · <a href={file(a.path, true)}>Save</a></> : '–'],
            sort: [a.fileName, a.docType, a.pages, time(a.uploadedAt), null],
          }))} />
        <p className="note">These are the licence, e-Bond and e-BG documents on file with the EODC cell.</p></>}

      {tab === 'eodc' && <>
        {epcg && <><h3 style={h3}>Installation certificate</h3>
          {queries('IC')}
          {subTable('IC', ['Ack no.', 'Certificate', 'Submitted', 'Status'], (x) => [`${x.details?.certifiedBy || ''} · ${fmtDate(x.details?.certDate)}`, time(x.details?.certDate)])}</>}
        <h3 style={{ ...h3, marginTop: epcg ? 18 : 0 }}>Export obligation discharge certificate (EODC)</h3>
        {queries('EODC')}
        {subTable('EODC', ['Ack no.', 'EODC no. / date (DGFT)', 'Submitted', 'Status'], (x) => [`${x.details?.eodcNo || ''} · ${fmtDate(x.details?.eodcDate)}`, x.details?.eodcNo])}
        {closed && <p className="attn" style={{ background: 'var(--okbg)', borderColor: '#c8dccd', color: 'var(--ok)' }}>Your EODC was accepted on {fmtDate(l.closedOn)} and the licence is closed.</p>}
        {!closed && <p className="note">To reply to a query, open <Link href="/importer/submissions">Submissions</Link>.</p>}</>}

      {tab === 'dl' && <>
        <h3 style={h3}>Deficiency letters</h3>
        {queries('DL')}
        {subTable('DL', ['Ack no.', 'Reference', 'Submitted', 'Status'], (x) => [`${x.details?.dlRef || ''} ${x.details?.dlDate ? `· ${fmtDate(x.details.dlDate)}` : ''}`, x.details?.dlRef])}
        <h3 style={{ ...h3, marginTop: 18 }}>Other documents</h3>
        {queries('MS')}
        {subTable('MS', ['Ack no.', 'Date · notes', 'Submitted', 'Status'], msCell)}</>}

      {tab === 'letters' && <div className="grid2">
        {(['alert', 'notice'] as const).map((kind) => {
          const list = (l.letters || []).filter((x: any) => x.kind === kind);
          return <div className="card" key={kind}><h3 style={{ fontFamily: 'inherit' }}>{kind === 'alert' ? 'Alerts' : 'Simple notices'}</h3>
            {list.map((x: any, i: number) => <div key={i} style={{ borderTop: '1px solid #e1dccd', padding: '10px 0' }}><b>{x.title}</b>
              {x.body && <div style={{ margin: '4px 0', whiteSpace: 'pre-wrap' }}>{x.body}</div>}
              <div className="note">{x.letterNo && <>No. {x.letterNo} · </>}{fmtDate(x.date)}{x.path && <> · <a href={file(x.path)} target="_blank">{kind === 'alert' ? 'Alert' : 'Notice'}.pdf</a></>}</div></div>)}
            {!list.length && <p className="note">None yet.</p>}</div>;
        })}
      </div>}

      {tab === 'adjudication' && <>
        <div className="grid3" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          <div className={`stage ${adj.scn?.no ? '' : 'pending'}`}><small className="k">Stage 1 · {adj.scn?.no ? 'Issued' : 'Not issued'}</small><h3 style={{ fontFamily: 'inherit' }}>Show cause notice</h3>
            {adj.scn?.no ? <><div>SCN No. {adj.scn.no}</div><div>Dated {fmtDate(adj.scn.date)}</div><div>Duty {rs(adj.scn.dutyAmount)}{adj.scn.interest ? ' + interest' : ''}</div>{adj.scn.path && <div><a href={file(adj.scn.path)} target="_blank">SCN.pdf</a></div>}</>
              : <p className="note">No show cause notice on this licence.</p>}</div>
          <div className={`stage ${adj.ph?.length ? '' : 'pending'}`}><small className="k">Stage 2 · {adj.ph?.length ? `${adj.ph.length} notice${adj.ph.length > 1 ? 's' : ''}` : 'None'}</small><h3 style={{ fontFamily: 'inherit' }}>Personal hearing</h3>
            {(adj.ph || []).map((p: any, i: number) => <div key={i} style={{ marginBottom: 8 }}>PH-{i + 1} · {fmtDate(p.phDate)}<div className="note">Hearing {fmtDate(p.hearingDate)} · {p.outcome}{p.path && <> · <a href={file(p.path)} target="_blank">PH.pdf</a></>}</div></div>)}
            {!adj.ph?.length && <p className="note">No hearing notices.</p>}</div>
          <div className={`stage ${adj.concluded ? '' : 'pending'}`}><small className="k">Stage 3 · {adj.concluded ? 'Concluded' : 'Pending'}</small><h3 style={{ fontFamily: 'inherit' }}>Order-in-Original</h3>
            {adj.oio?.no ? <><div>OIO No. {adj.oio.no}</div><div>Dated {fmtDate(adj.oio.date)}</div><div>Outcome: {adj.oio.outcome}</div>{adj.oio.path && <div><a href={file(adj.oio.path)} target="_blank">OIO.pdf</a></div>}</>
              : <p className="note">No order yet.</p>}</div>
        </div>
        <p className="note">Adjudication starts only if the export obligation is not discharged on time.</p></>}

      {tab === 'chat' && <div id="chat" style={{ scrollMarginTop: 20 }}><ChatPanel licenceNo={no} role="importer" title="Messages with the EODC cell" /></div>}
    </Shell>
  );
}
