import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import * as auth from '../lib/auth';
import { LIVE_CALL_URL } from '../lib/config';
import { formatDuration, isNotReached, outcome } from '../lib/verdict';
import Page from './ui/Page';
import Dot from './ui/Dot';
import Wave from './ui/Wave';

interface TranscriptLine {
  speaker: 'AI' | 'User';
  text: string;
}

interface LiveMessage {
  type: string;
  source?: string;
  speaker?: string;
  text: string;
  isFinal?: boolean;
  timestamp: string;
  status?: string;
}

interface CallDetails {
  _id: string;
  customerName: string;
  phoneNumber: string;
  status: string;
  duration: number;
  createdAt: string;
  updatedAt: string;
  transcription?: string;
  evaluation?: {
    result: string;
    comments: string[];
  };
  summary?: string;
  isSimulated?: boolean;
  module?: { _id: string; name: string };
  moduleName?: string;
  responses?: { [key: string]: string };
}

/** Lower case words only, so a question is found inside what the AI said. */
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

/** The call is over, but its verdict is still being worked out. */
const isJudging = (call: CallDetails) => call.status === 'completed' && !call.evaluation?.result && !call.summary
  && Date.now() - new Date(call.updatedAt).getTime() < 3 * 60 * 1000;

/** One call: the live conversation, then its result. */
const CallPage: React.FC = () => {
  const { id = '' } = useParams();
  // A different call starts from a clean page.
  return <Call key={id} callId={id} />;
};

const Call: React.FC<{ callId: string }> = ({ callId }) => {
  const [showTranscript, setShowTranscript] = useState(useLocation().hash === '#transcript');
  const [questions, setQuestions] = useState<string[]>([]);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [streamingAIText, setStreamingAIText] = useState<string>('');
  const [streamingUserText, setStreamingUserText] = useState<string>('');
  const [callStatus, setCallStatus] = useState<'connecting' | 'active' | 'completed' | 'failed'>('connecting');
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [callDuration, setCallDuration] = useState(0);
  const [statusText, setStatusText] = useState<string>('');
  const [callDetails, setCallDetails] = useState<CallDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');

  const wsRef = useRef<WebSocket | null>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const callStartTime = useRef<Date>(new Date());

  // Keep the newest line in view
  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight });
  }, [transcript, streamingAIText, streamingUserText]);

  // The module's questions, to show how far the call has got
  const moduleId = callDetails?.module?._id;
  useEffect(() => {
    if (!moduleId) return;
    auth.getUserModules()
      .then(modules => setQuestions([...(modules.find(m => m.id === moduleId)?.questions ?? [])].sort((a, b) => a.order - b.order).map(q => q.question)))
      .catch(() => {});
  }, [moduleId]);

  // Call duration timer
  useEffect(() => {
    if (callStatus === 'active') {
      const interval = setInterval(() => {
        setCallDuration(Math.max(0, Math.floor((Date.now() - callStartTime.current.getTime()) / 1000)));
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [callStatus]);

  // Fetch call details and setup WebSocket connection
  useEffect(() => {
    // Set when the page closes, so a slow load cannot open a leftover connection.
    let closed = false;
    // Set when the call is over, so the closing connection is not reopened.
    let finished = false;
    let shown = false;
    let failures = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    /** Keep trying, less and less often, until the call is back. */
    const tryAgain = (message = 'Connection lost, reconnecting...') => {
      setConnectionStatus('disconnected');
      setStatusText(message);
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(fetchCallDetails, Math.min(3000 * 2 ** failures++, 15000));
    };

    /** Drop the connection without its closing starting another one. */
    const hangUp = () => {
      if (!wsRef.current) return;
      wsRef.current.onclose = null;
      wsRef.current.onmessage = null;
      wsRef.current.close();
      wsRef.current = null;
    };

    // A lost network can take minutes to close the connection, but the browser knows at once.
    const handleOffline = () => {
      if (!wsRef.current || finished) return;
      hangUp();
      tryAgain();
    };
    const handleOnline = () => {
      if (!reconnectTimer) return;
      clearTimeout(reconnectTimer);
      failures = 0;
      fetchCallDetails();
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    const fetchCallDetails = async () => {
      reconnectTimer = undefined;
      setError('');

      try {
        const token = auth.getStoredToken();
        if (!token) {
          setError('Authentication required');
          return;
        }
        setStreamingAIText('');
        setStreamingUserText('');

        const data = await api.getCall(token, callId);
        if (closed) return;

        if (data.success && data.call) {
          shown = true;
          setCallDetails(data.call);
          const callStatus = data.call.status;

          // Set appropriate status and messages based on call state
          if (isJudging(data.call)) {
            setCallStatus('connecting');
            setCallDuration(data.call.duration || 0);
            setTranscript(parseStoredTranscript(data.call.transcription || ''));
            failures = 0;
            tryAgain('Call ended, working out the result...');
          } else if (callStatus === 'completed') {
            setCallStatus('completed');
            setCallDuration(data.call.duration || 0);

            if (data.call.transcription) {
              const parsedTranscript = parseStoredTranscript(data.call.transcription);
              setTranscript(parsedTranscript);
            }
          } else if (callStatus === 'failed' || callStatus === 'busy' || callStatus === 'no-answer' || callStatus === 'canceled') {
            setCallStatus('failed');
            setCallDuration(data.call.duration || 0);
            if (data.call.transcription) setTranscript(parseStoredTranscript(data.call.transcription));
          } else {
            // Active, ringing, initiated, or answered calls
            setCallStatus('connecting');
            setStatusText(
              callStatus === 'initiated' || callStatus === 'ringing'
                ? 'Call connecting...'
                : callStatus === 'answered'
                  ? 'Call in progress - waiting for transcript...'
                  : 'Connecting to live transcript...'
            );

            if (data.call.transcription) setTranscript(parseStoredTranscript(data.call.transcription));
            callStartTime.current = new Date(data.call.createdAt);
            setupWebSocketConnection(token);
          }
        } else if (shown && ![401, 403, 404].includes(data.httpStatus)) {
          tryAgain();
        } else {
          setError(data.error || 'Failed to load call details');
        }
      } catch (error) {
        console.error('Error fetching call details:', error);
        if (closed) return;
        if (shown) tryAgain();
        else setError('Could not load this call. Please try again in a minute.');
      } finally {
        if (!closed) setLoading(false);
      }
    };

    const setupWebSocketConnection = (token: string) => {
      try {
        hangUp();
        finished = false;
        const ws = new WebSocket(`${LIVE_CALL_URL}?callId=${callId}`, ['vokai', token]);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data);

            switch (message.type) {
              // Sent once the server has checked that this is our call.
              case 'connection_established':
                failures = 0;
                setConnectionStatus('connected');
                setCallStatus('active');
                setStatusText('');
                break;

              case 'transcript_update':
                handleTranscriptUpdate(message);
                break;

              case 'call_status':
                handleCallStatusUpdate(message);
                break;

              // Sent once the verdict is saved, so reload to show it.
              case 'call_completed':
                finished = true;
                fetchCallDetails();
                window.scrollTo({ top: 0 });
                break;

              default:
                console.log('Unknown WebSocket message type:', message.type);
            }
          } catch (error) {
            console.error('Error parsing WebSocket message:', error);
          }
        };

        ws.onclose = () => {
          wsRef.current = null;
          setConnectionStatus('disconnected');
          if (!finished) tryAgain();
        };

        ws.onerror = (error) => {
          console.error(' WebSocket error:', error);
          setConnectionStatus('disconnected');
        };

      } catch (error) {
        console.error('Failed to setup WebSocket connection:', error);
        tryAgain();
      }
    };

    const handleTranscriptUpdate = (message: LiveMessage) => {
      const source = message.source || message.speaker?.toLowerCase();

      if (!message.isFinal) {
        if (source === 'ai') {
          setStreamingAIText(message.text);
        } else {
          setStreamingUserText(message.text);
        }
        return;
      }

      // If final, clear streaming text and add to transcript
      if (source === 'ai') setStreamingAIText('');
      if (source === 'user') setStreamingUserText('');

      const newLine: TranscriptLine = {
        speaker: source === 'ai' ? 'AI' : 'User',
        text: message.text
      };

      setTranscript(prev => [...prev, newLine]);
    };

    const handleCallStatusUpdate = (message: LiveMessage) => {
      if (message.status === 'completed') setStatusText('Call ended, working out the result...');
      else if (['failed', 'busy', 'no-answer', 'canceled'].includes(message.status ?? '')) {
        finished = true;
        fetchCallDetails();
      }
    };

    fetchCallDetails();

    return () => {
      closed = true;
      clearTimeout(reconnectTimer);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      hangUp();
    };
  }, [callId]);

  // Parse stored transcript into TranscriptLine format
  const parseStoredTranscript = (transcription: string): TranscriptLine[] => {
    const lines = transcription.split('\n').filter(line => line.trim());
    const parsedLines: TranscriptLine[] = [];

    lines.forEach((line) => {
      const trimmedLine = line.trim();
      if (/^(VokAI|AI):/.test(trimmedLine)) {
        parsedLines.push({
          speaker: 'AI',
          text: trimmedLine.replace(/^(VokAI|AI):/, '').trim()
        });
      } else if (trimmedLine.startsWith('User:')) {
        parsedLines.push({
          speaker: 'User',
          text: trimmedLine.replace('User:', '').trim()
        });
      } else if (trimmedLine.includes('[Analysis:')) {
        parsedLines.push({
          speaker: 'AI',
          text: trimmedLine
        });
      }
    });

    return parsedLines;
  };

  const name = callDetails?.customerName ?? 'your lead';
  const moduleName = callDetails?.module?.name ?? callDetails?.moduleName;

  if (loading || !callDetails) {
    return (
      <Page title={error ? <><em>Something</em> went wrong</> : <><em>Opening</em> the call</>}>
        <div className="panel">
          {error ? <p role="alert" className="notice notice-error">{error}</p> : <p className="py-6 text-center text-sub">Loading the call...</p>}
          {error && (
            <div className="mt-4 flex flex-wrap gap-2.5">
              <button type="button" className="pill" onClick={() => window.location.reload()}>Try again</button>
              <Link to="/analytics" className="pill pill-light border border-field">Back to analytics</Link>
            </div>
          )}
        </div>
      </Page>
    );
  }

  const conversation = (
    <>
      {transcript.map((line, i) => <Speech key={i} who={line.speaker === 'AI' ? 'Vok.AI' : name} text={line.text} ai={line.speaker === 'AI'} />)}
      {/* Hidden from screen readers, which would read every few words again. */}
      <div aria-hidden="true">
        {streamingUserText && <Speech who={name} text={`${streamingUserText}…`} />}
        {streamingAIText && <Speech who="Vok.AI" text={`${streamingAIText}…`} ai />}
      </div>
    </>
  );

  // The call is over: show the result.
  if (callStatus === 'completed' || callStatus === 'failed') {
    const result = callDetails.evaluation?.result;
    const answers = Object.entries(callDetails.responses ?? {});
    const { label, color } = outcome(callDetails.status, result);
    const againLink = `/call?${new URLSearchParams({ ...(callDetails.module && { module: callDetails.module._id }), name })}`;
    const title = isNotReached(callDetails.status) ? <><em>Could not</em> reach {name}</>
      : result === 'YES' ? <><em>Yes,</em> call {name} back</>
      : result === 'MAYBE' ? <><em>Maybe,</em> follow up with {name}</>
      : result === 'NO' ? <><em>No,</em> {name} is not a match</>
      : result === 'DECLINED' ? <>{name} <em>declined</em> the call</>
      : result === 'INVESTIGATION_REQUIRED' ? <><em>Check</em> {name}'s answers yourself</>
      : <><em>No verdict</em> for {name}</>;

    return (
      <Page
        title={title}
        subtitle={callDetails.evaluation?.comments?.[0] || callDetails.summary}
        action={<Link to="/analytics#recent" className="pill pill-light">See all leads</Link>}
      >
        <div className="panel">
          <div className="mb-4 flex flex-wrap items-center gap-x-7 gap-y-2.5">
            <h2 className="display mr-auto text-2xl">{answers.length > 0 ? `What ${name} said` : 'About this call'}</h2>
            <span className="text-sub">{[moduleName, formatDuration(callDuration)].filter(Boolean).join(', ')}</span>
            <Dot color={color}>{label}</Dot>
          </div>
          <div className={showTranscript && transcript.length > 0 ? 'grid gap-x-8 lg:grid-cols-2' : ''}>
          {answers.length > 0 ? (
            <dl>
              {answers.map(([question, answer]) => (
                <div key={question} className="grid gap-x-6 gap-y-1 border-t border-line py-2 sm:grid-cols-2">
                  <dt className="text-sub sm:text-ink">{question}</dt><dd className="font-medium">{answer}</dd>
                </div>
              ))}
            </dl>
          ) : <p className="border-t border-line py-3 text-sub">{isNotReached(callDetails.status) ? 'Nobody spoke on this call, so there are no answers.' : 'There are no answers saved for this call.'}</p>}

          {showTranscript && transcript.length > 0 && (
            <section id="transcript" className="mt-4 scroll-mt-16 border-t border-line pt-3 lg:mt-0">
              <h3 className="display mb-1 text-xl">Full transcript</h3>
              <div className="lg:max-h-[max(200px,calc(100svh-435px))] lg:overflow-y-auto" tabIndex={0} role="region" aria-label="Full transcript">{conversation}</div>
            </section>
          )}
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5">
            {transcript.length > 0 && <button type="button" className="pill" aria-expanded={showTranscript} onClick={() => setShowTranscript(show => !show)}>{showTranscript ? 'Hide the transcript' : 'Read the full transcript'}</button>}
            {isNotReached(callDetails.status) && <Link to={againLink} className="pill">Try again</Link>}
            <Link to="/call" className="pill pill-light border border-field">Call another lead</Link>
          </div>
        </div>
        <CallNote simulated={callDetails.isSimulated} callId={callId} />
      </Page>
    );
  }

  // How many questions have been asked, and answered since.
  const lastAsked = questions.map(question => transcript.map(line => line.speaker === 'AI' && plain(line.text).includes(plain(question))).lastIndexOf(true));
  const lastReply = transcript.map(line => line.speaker).lastIndexOf('User');
  const tracked = lastAsked.some(index => index >= 0) || callDetails.isSimulated;
  const answered = lastAsked.filter(index => index >= 0 && lastReply > index).length;
  const speaking = Boolean(streamingAIText || streamingUserText);

  return (
    <Page
      title={<>On the line with <em>{name}</em></>}
      subtitle={[moduleName, callDetails.isSimulated ? 'simulated call' : callDetails.phoneNumber, formatDuration(callDuration)].filter(Boolean).join(', ')}
    >
      <div className="grid items-start gap-3 md:grid-cols-[minmax(0,2.2fr)_minmax(270px,1fr)]">
        <div ref={transcriptRef} className="panel h-[max(300px,calc(100svh-242px))] overflow-y-auto" role="log" aria-label="Conversation">
          {error && <p role="alert" className="notice notice-error">{error}</p>}
          {transcript.length === 0 && !speaking ? <p className="grid h-full place-items-center text-sub">{statusText || 'The conversation will appear here.'}</p> : conversation}
        </div>
        <div className="panel relative overflow-hidden">
          <img className="sway absolute -top-20 right-6 w-18" src="/phone.png" alt="" />
          <div className="mb-3 pr-28">
            <h2 className="display text-2xl">{tracked && questions.length > 0 ? <>{answered} of {questions.length}<br />answered</> : <>Call in<br />progress</>}</h2>
            <div className="mt-3">{speaking ? <Wave /> : <div className="grid h-14 items-center"><div className="h-0.5 rounded bg-cobalt" /></div>}</div>
          </div>
          <ol className="pt-1.5">
            {questions.map((question, i) => (
              <li key={i} className="flex justify-between gap-3 border-t border-line py-2 text-sm">
                <span>{question}</span>
                {tracked && lastAsked[i] >= 0 && (lastReply > lastAsked[i]
                  ? <span className="text-yes">Answered</span>
                  : <span className="shrink-0 font-medium text-cobalt">Asking now</span>)}
              </li>
            ))}
          </ol>
          <p className="border-t border-line pt-3 text-sm" role="status">
            <Dot color={connectionStatus === 'connected' ? 'var(--color-yes)' : 'var(--color-maybe)'}>{statusText || (connectionStatus === 'connected' ? 'Connected' : 'Connecting...')}</Dot>
          </p>
        </div>
      </div>
      <CallNote simulated={callDetails.isSimulated} callId={callId} />
    </Page>
  );
};

const Speech: React.FC<{ who: string; text: string; ai?: boolean }> = ({ who, text, ai }) => (
  <div className="grid gap-x-3.5 py-2 leading-normal sm:grid-cols-[88px_minmax(0,1fr)]">
    <span className="truncate text-sub">{who}</span>
    <p className={ai ? 'text-sub' : 'text-ink'}>{text}</p>
  </div>
);

const CallNote: React.FC<{ simulated?: boolean; callId: string }> = ({ simulated, callId }) => (
  <p className="mt-3 inline-block rounded-[9px] bg-white px-4 py-2 text-sm">
    {simulated ? 'Scripted customer. No phone or AI service is used.' : 'Real phone call.'} <span className="text-sub">Call ID {callId.slice(-8)}</span>
  </p>
);

export default CallPage;
