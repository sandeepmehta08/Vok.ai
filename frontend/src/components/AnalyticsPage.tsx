import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import * as auth from "../lib/auth";
import { api } from "../lib/api";
import { COLORS, formatDuration, isActive, isNotReached, outcome, type Verdict } from "../lib/verdict";
import Page from "./ui/Page";
import Dot from "./ui/Dot";
import Confirm, { type Question } from "./ui/Confirm";

interface CallData {
  _id: string;
  isSimulated?: boolean;
  moduleName?: string;
  customerName: string;
  phoneNumber: string;
  voice?: string;
  language?: string;
  status: string;
  duration: number;
  createdAt: string;
  evaluation?: { result: Verdict; comments: string[] };
  module?: { name: string; _id: string };
  callType?: 'individual' | 'bulk';
  batchId?: string;
}

const RANGE_DAYS = { week: 7, month: 30, year: 365 };
type Range = keyof typeof RANGE_DAYS;

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const VERDICT_ORDER: Verdict[] = ['YES', 'MAYBE', 'INVESTIGATION_REQUIRED', 'NO', 'DECLINED'];
const FIRST_ROWS = 10;

const moduleOf = (call: CallData) => call.module?.name || call.moduleName || 'Unknown module';
const share = (count: number, total: number) => (total ? Math.round((count / total) * 100) : 0);

/** Calls in progress first, then the best leads, then the ones not reached. */
const rank = (call: CallData) => {
  if (isActive(call.status)) return -1;
  const position = VERDICT_ORDER.indexOf(call.evaluation?.result as Verdict);
  return position >= 0 ? position : VERDICT_ORDER.length + (isNotReached(call.status) ? 0 : 1);
};

const count = (calls: CallData[]) => {
  const having = (...results: Verdict[]) => calls.filter(c => c.evaluation && results.includes(c.evaluation.result)).length;
  return {
    total: calls.length,
    yes: having('YES'),
    maybe: having('MAYBE'),
    no: having('NO'),
    declined: having('DECLINED'),
    check: having('INVESTIGATION_REQUIRED'),
    judged: calls.filter(c => c.evaluation?.result).length,
    completed: calls.filter(c => c.status === 'completed').length,
    notReached: calls.filter(c => isNotReached(c.status)).length,
  };
};
type Counts = ReturnType<typeof count>;

const groupBy = (calls: CallData[], key: (call: CallData) => string) => {
  const groups = new Map<string, CallData[]>();
  calls.forEach(call => groups.set(key(call), [...(groups.get(key(call)) ?? []), call]));
  return [...groups];
};

const formatDate = (date: string) =>
  new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const Stat: React.FC<{ value: React.ReactNode; label: string }> = ({ value, label }) => (
  <div className="flex-[1_1_90px]">
    <p className="display text-[38px] leading-none">{value}</p>
    <p className="mt-1 text-sm text-sub">{label}</p>
  </div>
);

const VerdictBar: React.FC<{ counts: Counts; slim?: boolean }> = ({ counts, slim }) => {
  const parts = [
    { label: 'yes', value: counts.yes, color: COLORS.yes },
    { label: 'maybe', value: counts.maybe, color: '#e0a02a' },
    { label: 'to check', value: counts.check, color: '#b7791f' },
    { label: 'no', value: counts.no, color: COLORS.no },
    { label: 'declined', value: counts.declined, color: '#7d3b34' },
    { label: 'not reached', value: counts.notReached, color: '#c5cdd8' },
    { label: 'no verdict', value: counts.total - counts.judged - counts.notReached, color: '#dfe6f3' },
  ].filter(part => part.value > 0);

  return (
    <div>
      <div className="flex gap-1" aria-hidden="true">
        {parts.map(({ label, value, color }) => <div key={label} className={slim ? 'h-3 rounded-md' : 'h-7 rounded-md'} style={{ flex: value, background: color }} />)}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
        {parts.map(({ label, value, color }) => (
          <li key={label}><Dot color={color}><span><b className="font-medium">{value}</b> {label} <span className="text-sub">({share(value, counts.total)}%)</span></span></Dot></li>
        ))}
      </ul>
    </div>
  );
};

const Meter: React.FC<{ label: string; value: string; percent: number }> = ({ label, value, percent }) => (
  <div className="py-[3px]">
    <div className="flex justify-between gap-3 text-sm leading-snug"><span className="min-w-0 [overflow-wrap:anywhere]">{label}</span><span className="shrink-0 font-medium tabular-nums">{value}</span></div>
    <div className="mt-1 h-2 rounded-full bg-[#dfe6f3]"><div className="h-2 rounded-full bg-cobalt" style={{ width: `${percent}%` }} /></div>
  </div>
);

const AnalyticsPage: React.FC = () => {
  const { user } = useAuth();
  const { hash } = useLocation();
  const [calls, setCalls] = useState<CallData[] | null>(null);
  const [updatedAt, setUpdatedAt] = useState(() => new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [range, setRange] = useState<Range>('month');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [showAll, setShowAll] = useState(false);
  const [busyCall, setBusyCall] = useState<string | null>(null);

  const [confirming, setConfirming] = useState<Question | null>(null);
  // So that a list requested just before a deletion cannot bring the call back.
  const deleted = useRef(new Set<string>());

  /** Quiet: a refresh in the background, which leaves the page alone if it fails. */
  const loadCalls = useCallback(async (quiet = false) => {
    if (!quiet) {
      setRefreshing(true);
      setError("");
    }
    try {
      const token = auth.getStoredToken();
      const data = token ? await api.getCallHistory(token) : { error: 'Please log in again.' };
      if (data.success) {
        setCalls((data.calls as CallData[]).filter(call => !deleted.current.has(call._id)));
        setUpdatedAt(new Date());
      } else if (!quiet) {
        setError(data.error || 'Your calls could not be loaded.');
      }
    } catch (error) {
      console.error('Error fetching analytics:', error);
      if (!quiet) setError('Could not reach the server. Please try again in a minute.');
    } finally {
      if (!quiet) setRefreshing(false);
    }
  }, []);

  useEffect(() => { loadCalls(); }, [user?._id, loadCalls]);

  // Keep the list up to date while a call is still going on.
  const hasActive = calls?.some(call => isActive(call.status)) ?? false;
  useEffect(() => {
    if (!hasActive) return;
    const interval = setInterval(() => { if (!document.hidden) loadCalls(true); }, 10000);
    return () => clearInterval(interval);
  }, [hasActive, loadCalls]);

  const loaded = calls !== null;
  useEffect(() => {
    if (loaded && hash === '#recent') document.getElementById('recent')?.scrollIntoView();
  }, [loaded, hash]);

  const inRange = useMemo(() => {
    const since = updatedAt.getTime() - RANGE_DAYS[range] * 24 * 60 * 60 * 1000;
    return (calls ?? []).filter(call => new Date(call.createdAt).getTime() >= since);
  }, [calls, range, updatedAt]);

  const moduleNames = [...new Set((calls ?? []).map(moduleOf))].sort();
  // A module whose last call was deleted is no longer there to filter by.
  const filter = moduleNames.includes(moduleFilter) ? moduleFilter : 'all';
  const shown = filter === 'all' ? inRange : inRange.filter(call => moduleOf(call) === filter);

  const deleteCall = async (call: CallData) => {
    setBusyCall(call._id);
    setError("");
    try {
      const data = await api.deleteCall(auth.getStoredToken() || '', call._id);
      if (data.success) {
        deleted.current.add(call._id);
        setCalls(current => current?.filter(c => c._id !== call._id) ?? null);
      } else setError(data.error || 'The call could not be deleted.');
    } catch (error) {
      console.error('Error deleting call:', error);
      setError('The call could not be deleted. Please try again.');
    } finally {
      setBusyCall(null);
    }
  };

  const callAgain = async (call: CallData) => {
    if (!call.module) return;
    setBusyCall(call._id);
    setError("");
    try {
      const data = await api.initiateCall(auth.getStoredToken() || '', call.module._id, call.phoneNumber, call.customerName, call.voice, call.language);
      if (data.success) await loadCalls();
      else setError(data.error || 'The call could not be started.');
    } catch (error) {
      console.error('Error retrying call:', error);
      setError('The call could not be started. Please try again.');
    } finally {
      setBusyCall(null);
    }
  };

  if (!calls) {
    return (
      <Page title="Analytics" subtitle="See which leads to call back first.">
        <div className="panel text-center">
          {error ? (
            <>
              <p role="alert" className="notice notice-error mx-auto mb-4 w-fit">{error}</p>
              <button type="button" className="pill" onClick={() => loadCalls()} disabled={refreshing}>Try again</button>
            </>
          ) : <p className="py-10 text-sub">Loading your calls...</p>}
        </div>
      </Page>
    );
  }

  const counts = count(shown);
  const talkTime = shown.filter(call => call.status === 'completed').reduce((sum, call) => sum + (call.duration || 0), 0);
  const byDate = (a: CallData, b: CallData) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  const sorted = [...shown].sort((a, b) => rank(a) - rank(b) || byDate(a, b));
  const rows = showAll ? sorted : sorted.slice(0, FIRST_ROWS);
  const modules = groupBy(shown.filter(call => call.evaluation?.result), moduleOf)
    .map(([name, group]) => ({ name, ...count(group) }))
    .sort((a, b) => b.yes / b.judged - a.yes / a.judged);
  const campaigns = groupBy(shown.filter(call => call.callType === 'bulk' && call.batchId), call => call.batchId!)
    .map(([id, group]) => ({ id, name: moduleOf(group[0]), date: group[0].createdAt, counts: count(group) }))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <Page
      title={<><em>{NUMBER_WORDS[counts.yes] ?? counts.yes}</em> {counts.yes === 1 ? 'lead' : 'leads'} to call back</>}
      subtitle={user?.isDemo ? 'Sample data: these are simulated calls, not real customers.' : `From ${counts.total} ${counts.total === 1 ? 'call' : 'calls'} in the last ${range}.`}
      width={1240}
      action={
        <div className="nav flex flex-wrap items-center gap-2 text-ink">
        <span className="text-sm text-white">Updated {updatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
        <button type="button" className="pill pill-light" onClick={() => loadCalls()} disabled={refreshing}>{refreshing ? 'Refreshing...' : 'Refresh'}</button>
        <select aria-label="Voice module" className="field w-auto max-w-full border-transparent" value={filter} onChange={e => setModuleFilter(e.target.value)}>
          <option value="all">All modules</option>
          {moduleNames.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <div role="group" aria-label="Time range" className="flex rounded-[9px] bg-white p-1">
          {(Object.keys(RANGE_DAYS) as Range[]).map(option => (
            <button
              key={option}
              type="button"
              aria-pressed={range === option}
              onClick={() => setRange(option)}
              className={`min-h-8.5 rounded-md px-3.5 text-sm capitalize ${range === option ? 'bg-ink text-white' : 'hover:bg-tint'}`}
            >
              {option}
            </button>
          ))}
        </div>
        </div>
      }
    >
      {error && <p role="alert" className="notice notice-error mb-4">{error}</p>}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-3">
      <section aria-label="Summary" className="panel lg:py-3.5">
        <div className="flex flex-wrap gap-5">
          <Stat value={counts.total} label="Total calls" />
          <Stat value={`${share(counts.completed, counts.total)}%`} label={`Completed (${counts.completed})`} />
          <Stat value={formatDuration(counts.completed ? talkTime / counts.completed : 0)} label="Average length" />
          <Stat value={counts.notReached} label="Not reached" />
        </div>
        {counts.total > 0 && <div className="mt-3"><VerdictBar counts={counts} /></div>}
      </section>

      {counts.total > 0 && (
        <div className="grid gap-3 max-lg:md:grid-cols-2">
          <section className="panel lg:py-3.5">
            <h2 className="display mb-1 text-2xl">Call funnel</h2>
            {[['Called', counts.total], ['Completed', counts.completed], ['Got a verdict', counts.judged], ['Qualified', counts.yes]].map(([label, value]) => (
              <Meter key={label} label={String(label)} value={`${value} (${share(Number(value), counts.total)}%)`} percent={share(Number(value), counts.total)} />
            ))}
          </section>
          <section className="panel lg:py-3.5">
            <h2 className="display mb-1 text-2xl">Qualified by module</h2>
            {modules.map(({ name, yes, judged }) => (
              <Meter key={name} label={name} value={`${yes} of ${judged} (${share(yes, judged)}%)`} percent={share(yes, judged)} />
            ))}
            {modules.length === 0 && <p className="py-2 text-sub">No call has a verdict yet.</p>}
          </section>
        </div>
      )}
        </div>

      <section id="recent" className="panel flex scroll-mt-16 flex-col lg:h-0 lg:min-h-full">
        <div className="mb-1 flex flex-wrap items-center gap-x-4">
          <h2 className="display mr-auto text-2xl">Recent calls</h2>
          <span className="text-sm text-sub">Best leads first</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <div className="border-t border-line py-10 text-center">
            <p className="mb-5 text-sub">No calls in the last {range}{filter === 'all' ? '' : ` for ${filter}`}.</p>
            <Link to="/call" className="pill">Start a call</Link>
          </div>
        ) : (
          <table className="calls w-full">
            <thead className="max-md:sr-only">
              <tr className="text-sub"><th scope="col">Customer</th><th scope="col">Result</th><th scope="col">Length</th><th scope="col">Date</th><th scope="col">Action</th></tr>
            </thead>
            <tbody>
              {rows.map(call => {
                const { label, color } = outcome(call.status, call.evaluation?.result);
                const busy = busyCall === call._id;
                return (
                  <tr key={call._id} className="max-md:grid max-md:grid-cols-[1fr_auto] max-md:border-b max-md:border-line max-md:py-2 max-md:last:border-0 max-md:*:border-0! max-md:*:p-1!">
                    <th scope="row">
                      <span className="block font-medium [overflow-wrap:anywhere]">{call.customerName}</span>
                      <span className="block text-sm text-sub [overflow-wrap:anywhere]">{moduleOf(call)}{call.isSimulated ? '' : `, ${call.phoneNumber}`}</span>
                    </th>
                    <td><Dot color={color}>{label}</Dot></td>
                    <td className="tabular-nums max-md:hidden">{formatDuration(call.duration)}</td>
                    <td className="text-sm whitespace-nowrap text-sub max-md:col-span-2">{formatDate(call.createdAt)}</td>
                    <td className="max-md:col-span-2">
                      <div className="-ml-2 flex">
                        {isNotReached(call.status)
                          ? <Link to={`/calls/${call._id}`} className="text-btn">Details</Link>
                          : <Link to={isActive(call.status) ? `/calls/${call._id}` : `/calls/${call._id}#transcript`} className="text-btn">{isActive(call.status) ? 'Watch live' : 'Transcript'}</Link>}
                        {/* A simulated call has no number to dial, so it opens the form instead. */}
                        {!isActive(call.status) && call.module && (call.isSimulated
                          ? <Link to={`/call?${new URLSearchParams({ module: call.module._id, name: call.customerName })}`} className="text-btn">Call again</Link>
                          : <button type="button" className="text-btn" onClick={() => callAgain(call)} disabled={busy}>Call again</button>)}
                        <button type="button" className="text-btn text-no" aria-label={`Delete the call to ${call.customerName}`} onClick={() => setConfirming({ title: `Delete the call to ${call.customerName}?`, text: 'The answers, verdict and transcript will be gone for good.', action: 'Delete call', run: () => deleteCall(call) })} disabled={busy}>{busy ? 'Wait...' : 'Delete'}</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {sorted.length > FIRST_ROWS && (
          <button type="button" className="text-btn mt-2 px-0" onClick={() => setShowAll(all => !all)}>{showAll ? 'Show fewer calls' : `Show all ${sorted.length} calls`}</button>
        )}
        </div>
      </section>
      </div>

      {campaigns.length > 0 && (
        <section className="panel mt-3">
          <h2 className="display mb-1 text-2xl">Bulk call campaigns</h2>
          {campaigns.map(({ id, name, date, counts: batch }) => (
            <div key={id} className="border-t border-line py-4">
              <div className="mb-3 flex flex-wrap items-baseline gap-x-4">
                <span className="mr-auto font-medium">{name}</span>
                <span className="text-sm text-sub">{formatDate(date)}, {batch.total} {batch.total === 1 ? 'contact' : 'contacts'}, {share(batch.yes, batch.judged)}% qualified</span>
              </div>
              <VerdictBar counts={batch} slim />
            </div>
          ))}
        </section>
      )}
      <Confirm question={confirming} onClose={() => setConfirming(null)} />
    </Page>
  );
};

export default AnalyticsPage;
