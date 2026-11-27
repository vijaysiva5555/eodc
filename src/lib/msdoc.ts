import { fmtDate } from './format';
import { time, type SortVal } from './sort';

// "Other document" submissions: date and notes (older ones have a subject and remarks instead).
export function msCell(x: any): [string, SortVal] {
  const d = x.details || {};
  if (d.docDate) return [[fmtDate(d.docDate), d.notes].filter(Boolean).join(' · '), time(d.docDate)];
  return [[d.subject, d.remarks].filter(Boolean).join(' · ') || '–', d.subject || ''];
}
