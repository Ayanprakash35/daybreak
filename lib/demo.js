// `npm run demo`: sample inbox/calendar/school data layered on top of the latest
// real edition (for news, sport and videos), so the layout can be previewed
// before any account is connected. Nothing here is written to disk.
import { currentBrief } from './brief.js';

const at = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export function demoBrief() {
  const real = currentBrief() || {};
  return {
    ...real,
    edition: real.edition || 1,
    date: new Date().toLocaleDateString('en-CA'),
    generatedAt: new Date().toISOString(),
    ai: true,
    greeting: 'Good morning, Sam.',
    lead: 'Two classes and a CAS meeting today, and the Physics IA draft is due tomorrow — that is the one thing to protect time for. Ms Carter is waiting on your EE research question, and the Davis Cup final wrapped up overnight.',
    schedule: [
      { title: 'TOK — Knowledge & Technology', start: at(8, 30), end: at(9, 30), location: 'Room 204', provider: 'outlook', prep: 'Bring your exhibition object notes', link: '#' },
      { title: 'CAS project check-in', start: at(13, 0), end: at(13, 30), location: 'Teams', meet: '#', provider: 'outlook', prep: 'Update the reflection log before this', link: '#' },
      { title: 'Football practice', start: at(17, 0), end: at(18, 30), location: 'Main ground', provider: 'google', prep: '', link: '#' },
    ],
    mail: {
      needsYou: [
        { from: 'Ms Helen Carter', subject: 'EE research question — final version?', line: 'Wants your final RQ by Friday so she can sign off the proposal.', provider: 'outlook', date: at(6, 40), link: '#' },
        { from: 'Leo Fernandes', subject: 'Econ IA commentary swap', line: 'Asks if you can review his commentary tonight; he will read yours.', provider: 'gmail', date: at(0, 15), link: '#' },
      ],
      fyi: [
        { from: 'Indus Exams Office', subject: 'Mock exam timetable published', line: 'Mocks start 8 Dec; timetable attached.', provider: 'outlook', date: at(5, 10), link: '#' },
        { from: 'GitHub', subject: 'Your pull request was merged', line: 'The accessibility fixes you sent were merged.', provider: 'gmail', date: at(2, 5), link: '#' },
      ],
      newsletters: [
        { from: 'The Hustle', subject: 'Why everyone is buying gold', line: 'Central banks keep stacking gold; prices at record highs.', provider: 'gmail', date: at(4), link: '#' },
      ],
    },
    away: [
      { headline: 'Mock exam dates are out', detail: 'Exams office published the December mock timetable — Economics Paper 1 is first, on 8 Dec.', links: [] },
      { headline: 'Your pull request was merged', detail: 'The maintainer merged your accessibility fixes overnight.', links: [] },
      { headline: 'New Physics resource on the LMS', detail: 'Mr Iyer uploaded "IA assessment criteria — annotated exemplar".', links: [] },
    ],
    lms: { notices: [{ title: 'Physics: IA draft submission window opens' }], newResources: [{ title: 'IA assessment criteria — annotated exemplar', teacher: 'Mr Iyer' }] },
    tasks: [
      { id: 'd1', text: 'Finish Physics IA draft — analysis section', detail: 'Due tomorrow · uploaded on LMS', source: 'school', priority: 'high', done: false, carriedDays: 0 },
      { id: 'd2', text: 'Send Ms Carter your final EE research question', detail: 'She needs it by Friday', source: 'outlook', priority: 'high', done: false, carriedDays: 1 },
      { id: 'd3', text: 'Review Leo’s Econ IA commentary', detail: 'Swap feedback tonight', source: 'gmail', priority: 'normal', done: false, carriedDays: 0 },
      { id: 'd4', text: 'Update CAS reflection log before 1 pm check-in', detail: '', source: 'calendar', priority: 'normal', done: false, carriedDays: 0 },
      { id: 'd5', text: 'Pay school trip fee', detail: '', source: 'you', priority: 'normal', done: true, carriedDays: 0 },
    ],
    school: [
      { id: 'mA', title: 'Physics IA — full draft', subject: 'Physics HL', kind: 'IA', due: inDays(1), origin: 'you', done: false },
      { id: 'lB', title: 'Unit 3 end-of-lesson test', subject: 'Mathematics AA', kind: 'EOL test', due: inDays(2), origin: 'lms', done: false },
      { id: 'mC', title: 'Extended Essay — research question', subject: 'Economics', kind: 'EE', due: inDays(2), origin: 'you', done: false },
      { id: 'lD', title: 'Formative: Market failure case study', subject: 'Economics HL', kind: 'FA', due: inDays(5), origin: 'lms', done: false },
      { id: 'mE', title: 'TOK exhibition — object 3 commentary', subject: 'TOK', kind: 'TOK', due: inDays(9), origin: 'you', done: false },
    ],
    status: { ...(real.status || {}), gmail: { state: 'ok', count: 3 }, outlook: { state: 'ok', count: 2 }, lms: { state: 'ok', count: 2 } },
  };
}

/** A made-up flight. DAYBREAK_DEMO=air shows it halfway there, =landed after touchdown. */
export function demoFlights() {
  const mode = process.env.DAYBREAK_DEMO, now = Date.now(), iso = ms => new Date(now + ms).toISOString(), M = 60000;
  const base = { id: 'demo', number: '6E 123', airline: 'IndiGo', callsign: 'IGO123', from: 'BLR', to: 'DEL', fromCity: 'Bengaluru', toCity: 'Delhi', terminal: '1', gate: '', seat: '12A', pnr: 'ABC123', cabinKg: '7', checkinKg: '15', aircraft: 'A321' };
  const times = (a, b) => { const z = d => new Date(now + d + 330 * M).toISOString(); return { departsAt: iso(a), arrivesAt: iso(b), date: z(a).slice(0, 10), dep: z(a).slice(11, 16), arr: z(b).slice(11, 16) }; };
  if (mode === 'air') return [{ ...base, ...times(-95 * M, 70 * M), track: { airborne: true, tookOffAt: iso(-80 * M), seenAt: iso(-M), kmh: 842, altFt: 36000, leftKm: 790, progress: .55, eta: iso(64 * M) } }];
  if (mode === 'landed') return [{ ...base, ...times(-190 * M, -25 * M), track: { airborne: true, tookOffAt: iso(-175 * M), landedAt: iso(-32 * M), progress: 1 } }];
  return [{ ...base, ...times(4 * 1440 * M + 50 * M, 4 * 1440 * M + 215 * M) }];
}
