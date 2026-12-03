import { isRecentError } from './api';

// What kind of message is this? An error from the server, a problem found in the browser, or good news.
const PROBLEM = /^(couldn'?t|could not|cannot|can'?t|failed|unable|error|invalid|please |enter |choose |pick |fix |attach |select |upload the|wrong|not allowed|too (many|large|big)|you can only|only |that link expired|warning\b)|\b(failed|not found|denied|expired|is required|must be|couldn'?t|could not|isn'?t allowed|went wrong|not (completed|connected|saved|sent|accepted|available|configured)|no permission)\b/i;
export function toastKind(text) {
  if (isRecentError(text)) return 'error';
  return PROBLEM.test(String(text).trim()) ? 'error' : 'success';
}

// "Sent. The SIS team will reply here." -> title "Sent", detail "The SIS team will reply here."
// Splits after the first sentence (up to 64 characters), but not after "Mr.", "Mrs.", "Dr."…
const ABBR = /(^|\s)(mr|mrs|ms|miss|dr|prof|st|no|vs|e\.g|i\.e)\.$/i;
export function splitToast(text) {
  const s = String(text || '').trim(), re = /[.!?](?=\s+\S)/g;
  let m;
  while ((m = re.exec(s)) && m.index < 64) {
    const title = s.slice(0, m.index + 1);
    if (ABBR.test(title)) continue;
    return { title: title.replace(/\.$/, ''), body: s.slice(m.index + 1).trim() };
  }
  return { title: s.replace(/\.$/, ''), body: '' };
}
