/** How each verdict and call status is worded and coloured everywhere. */
export type Verdict = 'YES' | 'NO' | 'MAYBE' | 'INVESTIGATION_REQUIRED' | 'DECLINED';

export const COLORS = {
  yes: 'var(--color-yes)',
  maybe: 'var(--color-maybe)',
  no: 'var(--color-no)',
  none: 'var(--color-none)',
  active: 'var(--color-cobalt)',
};

const VERDICTS: Record<Verdict, { label: string; color: string }> = {
  YES: { label: 'Yes', color: COLORS.yes },
  MAYBE: { label: 'Maybe', color: COLORS.maybe },
  INVESTIGATION_REQUIRED: { label: 'Needs a check', color: COLORS.maybe },
  NO: { label: 'No', color: COLORS.no },
  DECLINED: { label: 'Declined', color: COLORS.no },
};

const STATUSES: Record<string, { label: string; color: string }> = {
  completed: { label: 'No verdict', color: COLORS.none },
  failed: { label: 'Failed', color: COLORS.none },
  busy: { label: 'Busy', color: COLORS.none },
  'no-answer': { label: 'No answer', color: COLORS.none },
  canceled: { label: 'Canceled', color: COLORS.none },
  queued: { label: 'Queued', color: COLORS.active },
  initiated: { label: 'Starting', color: COLORS.active },
  ringing: { label: 'Ringing', color: COLORS.active },
  answered: { label: 'Answered', color: COLORS.active },
  'in-progress': { label: 'In progress', color: COLORS.active },
};

const NOT_REACHED = ['failed', 'busy', 'no-answer', 'canceled'];

export const isNotReached = (status: string) => NOT_REACHED.includes(status);
export const isActive = (status: string) => status !== 'completed' && !isNotReached(status);

/** What to show for a call: its verdict, or how far it got. */
export const outcome = (status: string, result?: string) =>
  VERDICTS[result as Verdict] ?? STATUSES[status] ?? { label: 'Unknown', color: COLORS.none };

export const formatDuration = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
