// Eizan Railway autumn 2026 service. Each departure shares a train column
// with a published stop time at the other station (PDFs 453 and 454).
const eizanAutumn = {
  weekday: {
    source: 'https://eizandensha.co.jp/uploads/453_file_path1.pdf',
    demachiyanagi: [
      '05:42 06:12 06:28 06:49 07:11 07:37 08:02 08:24 08:45 09:00 09:15 09:30',
      '09:45 10:00 10:15 10:30 10:45 11:00 11:15 11:30 11:45 12:00 12:15 12:30',
      '12:45 13:00 13:15 13:30 13:45 14:00 14:15 14:30 14:45 15:00 15:15 15:30',
      '15:45 16:00 16:15 16:30 16:45 17:01 17:26 17:49 18:13 18:37 19:01 19:31',
      '20:02 20:27 20:43 21:06 21:51 22:30',
    ].join(' '),
    kibuneguchi: [
      '05:52 06:33 06:49 07:10 07:32 07:58 08:23 08:45 09:06 09:21 09:36 09:52',
      '10:07 10:22 10:37 10:52 11:07 11:22 11:37 11:52 12:07 12:22 12:37 12:52',
      '13:07 13:22 13:37 13:52 14:07 14:22 14:37 14:52 15:07 15:22 15:37 15:52',
      '16:07 16:22 16:37 16:52 17:07 17:23 17:47 18:10 18:34 18:58 19:23 19:53',
      '20:23 20:48 21:04 21:27 21:56 22:36 23:06',
    ].join(' '),
  },
  holiday: {
    source: 'https://eizandensha.co.jp/uploads/454_file_path1.pdf',
    demachiyanagi: [
      '05:42 06:12 06:32 07:00 07:30 07:45 08:00 08:15 08:30 08:45 09:00 09:15',
      '09:30 09:45 10:00 10:13 10:26 10:39 10:52 11:05 11:18 11:31 11:44 11:57',
      '12:10 12:23 12:36 12:49 13:02 13:15 13:28 13:41 13:54 14:07 14:20 14:33',
      '14:46 14:59 15:12 15:25 15:38 15:51 16:04 16:17 16:30 16:43 16:56 17:09',
      '17:22 17:35 17:48 18:01 18:14 18:27 18:40 18:53 19:06 19:19 19:32 19:45',
      '20:02 20:24 20:44 21:02 21:48 22:30',
    ].join(' '),
    kibuneguchi: [
      '05:52 06:33 06:53 07:21 07:51 08:06 08:21 08:36 08:51 09:06 09:21 09:38',
      '09:55 10:22 10:35 10:48 11:01 11:14 11:27 11:40 11:53 12:06 12:19 12:32',
      '12:45 12:58 13:11 13:24 13:37 13:50 14:03 14:16 14:29 14:42 14:55 15:08',
      '15:21 15:34 15:47 16:00 16:13 16:26 16:39 16:52 17:05 17:18 17:31 17:44',
      '17:57 18:10 18:23 18:36 18:49 19:02 19:15 19:28 19:41 19:54 20:07 20:22',
      '20:35 20:46 21:05 21:23 21:56 22:36 23:06',
    ].join(' '),
  },
} as const;

function eizanStation(label:string) {
  const name=label.trim().normalize('NFKC').toLowerCase().replace(/(?:station|[駅站])$/u,'').trim();
  if (['出町柳','demachiyanagi'].includes(name)) return 'demachiyanagi';
  if (['貴船口','贵船口','kibuneguchi'].includes(name)) return 'kibuneguchi';
}

export function getEizanDepartures({board,alight,date}:{board:string;alight:string;date:string}):
  {departures:string[];source:string}|undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date<'2026-11-09' || date>'2026-12-11') return;
  const instant=new Date(date+'T00:00:00Z');
  if (!Number.isFinite(instant.valueOf()) || instant.toISOString().slice(0,10)!==date) return;
  const start=eizanStation(board), end=eizanStation(alight);
  if (!start || !end || start===end) return;
  const day=instant.getUTCDay();
  // Labor Thanksgiving Day is the only Japanese national holiday in this period.
  const holiday=day===0 || day===6 || date==='2026-11-23';
  if (holiday && (date<'2026-11-14' || date>'2026-12-06')) return;
  const sheet=eizanAutumn[holiday?'holiday':'weekday'];
  return {departures:sheet[start].split(' '),source:sheet.source};
}
