import React, { useState, useRef, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import * as auth from "../lib/auth";
import { api } from "../lib/api";
import { useAuth } from "../contexts/AuthContext";
import Page from "./ui/Page";

interface Contact {
  name: string;
  phone: string;
  selected: boolean;
}

/** Split one CSV line, keeping commas inside quotes: "Mehta, A",9000000001 */
const splitCsvLine = (line: string) =>
  [...`,${line}`.matchAll(/,(?:\s*"((?:[^"]|"")*)"\s*|([^,]*))/g)]
    .map(([, quoted, plain]) => (quoted !== undefined ? quoted.replace(/""/g, '"') : plain).trim());

const CSV_TEMPLATE = "name,phone\nCustomer One,9000000001\nCustomer Two,9000000002";

// List of Google TTS voices with local MP3 samples
const GOOGLE_TTS_VOICES = [
  { id: 'NEERJA', name: 'Neerja', gender: 'Female', type: 'Neural2', demo: '/audio/voice-samples/neerja_neerja.mp3', description: 'Indian English (Premium)' },
  { id: 'DIVYA', name: 'Divya', gender: 'Female', type: 'Neural2', demo: '/audio/voice-samples/divya_divya.mp3', description: 'Indian English Alt (Premium)' },
  { id: 'ADITI', name: 'Aditi', gender: 'Female', type: 'Wavenet', demo: '/audio/voice-samples/aditi_aditi.mp3', description: 'Indian English (High Quality)' },
  { id: 'PRABHAT', name: 'Prabhat', gender: 'Male', type: 'Neural2', demo: '/audio/voice-samples/prabhat_prabhat.mp3', description: 'Indian English (Premium)' },
  { id: 'KAVYA', name: 'Kavya', gender: 'Male', type: 'Neural2', demo: '/audio/voice-samples/kavya_kavya.mp3', description: 'Indian English Alt (Premium)' },
  { id: 'RAVI', name: 'Ravi', gender: 'Male', type: 'Wavenet', demo: '/audio/voice-samples/ravi_ravi.mp3', description: 'Indian English (High Quality)' },
];

const LANGUAGES = [
  { id: 'english', name: 'English', available: true },
  { id: 'hindi', name: 'हिन्दी (Hindi)', available: true },
  { id: 'bengali', name: 'Bengali', available: false },
];

const StartCallPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [userModules, setUserModules] = useState<auth.VoiceModule[] | null>(null);
  const [modulesFailed, setModulesFailed] = useState(false);
  const [callingBlocked, setCallingBlocked] = useState<string | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [manualName, setManualName] = useState(params.get("name") ?? "");
  const [manualPhone, setManualPhone] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [search, setSearch] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [calling, setCalling] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState('NEERJA');
  const [playingVoice, setPlayingVoice] = useState<string | null>(null);
  const [selectedModule, setSelectedModule] = useState<auth.VoiceModule | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState('english');

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopDemo = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingVoice(null);
  };

  const playDemo = async (voiceId: string) => {
    stopDemo();
    if (playingVoice === voiceId) return;

    // Get the direct MP3 URL for this voice
    const voice = GOOGLE_TTS_VOICES.find(v => v.id === voiceId);
    if (!voice) {
      setError(`Voice ${voiceId} not found`);
      return;
    }

    const audioUrl = voice.demo;
    setPlayingVoice(voiceId);
    
    // Create and play audio directly from the MP3 file
    const audio = new Audio(audioUrl);
    audioRef.current = audio;
    
    audio.onended = () => {
      setPlayingVoice(null);
    };
    
    audio.onerror = (error) => {
      console.error(` Audio playback error for ${voiceId}:`, error);
      setPlayingVoice(null);
      setError(`Failed to play voice preview for ${voiceId}. Please try again.`);
    };
    
    // Start playing
    try {
      await audio.play();
    } catch (playError) {
      if (audioRef.current !== audio) return; // stopped before it started
      console.error(` Failed to play audio for ${voiceId}:`, playError);
      setPlayingVoice(null);
      setError(`Failed to play voice preview for ${voiceId}. Please try again.`);
    }
  };

  // Set when the page closes, so finished calls do not pull the user off another page.
  const closed = useRef(false);

  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  // Start with the module named in the link, or the only one there is.
  useEffect(() => {
    let left = false;
    auth.getUserModules()
      .then(modules => {
        if (left) return;
        setUserModules(modules);
        setSelectedModule(modules.find(m => m.id === params.get('module')) ?? (modules.length === 1 ? modules[0] : null));
      })
      .catch(() => { if (!left) setModulesFailed(true); });
    return () => { left = true; };
  }, [params]);

  const openCall = (call: { _id: string }) => { if (!closed.current) navigate(`/calls/${call._id}`); };

  // Minimal CSV parser: expects header row with 'name' and 'phone' columns
  const parseCSV = (csv: string) => {
    const lines = csv.trim().split(/\r?\n/);
    if (lines.length < 2) return [];
    const headers = splitCsvLine(lines[0]).map(h => h.toLowerCase());
    const nameIdx = headers.indexOf("name");
    const phoneIdx = headers.indexOf("phone");
    if (nameIdx === -1 || phoneIdx === -1) return [];
    return lines.slice(1).map(line => {
      const cols = splitCsvLine(line);
      return {
        name: cols[nameIdx]?.trim() || "",
        phone: cols[phoneIdx]?.trim() || "",
        selected: true,
      };
    }).filter(c => c.phone);
  };

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      const parsed = parseCSV(text);
      if (parsed.length === 0) {
        setError("Invalid CSV. Use columns: name, phone");
        setContacts([]);
      } else {
        setContacts(parsed);
        setError("");
        setSuccess("CSV uploaded successfully!");
        setTimeout(() => setSuccess(""), 2000);
      }
    };
    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = ""; // so choosing the same file again still works
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
  };

  const handleSelectAll = (checked: boolean) => {
    // Only the contacts on screen, so a search never selects people out of sight.
    setContacts(cs => cs.map(c => (filteredContacts.includes(c) ? { ...c, selected: checked } : c)));
  };

  const handleContactSelect = (idx: number, checked: boolean) => {
    setContacts(cs => cs.map((c, i) => i === idx ? { ...c, selected: checked } : c));
  };

  useEffect(() => {
    const token = auth.getStoredToken();
    if (user && token) api.getCallConfig(token).then(({ reason }) => setCallingBlocked(reason)).catch(() => {});
  }, [user]);

  const handleSimulate = async () => {
    const token = auth.getStoredToken();
    if (!token || !selectedModule?.id) return;
    setError("");
    setCalling(true);
    try {
      const name = contacts.find(c => c.selected)?.name || manualName.trim() || "Rahul";
      const result = await api.simulateCall(token, selectedModule.id, name);
      if (result.success) openCall(result.call);
      else setError(result.error || "Could not start the simulated call");
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setCalling(false);
    }
  };

  const makeCallToBackend = async (contact: { name: string; phone: string }, watch: boolean) => {
    try {
      const token = auth.getStoredToken();
      
      if (!token) {
        console.error('No authentication token found');
        setError('Authentication required. Please sign in again.');
        return false;
      }

      if (!selectedModule?.id) return false;

      // Pass selectedVoice and selectedLanguage to backend
      const result = await api.initiateCall(
        token,
        selectedModule.id,
        contact.phone,
        contact.name,
        selectedVoice,
        selectedLanguage
      );

      if (result.success) {
        if (watch) openCall(result.call);
        return true;
      } else {
        console.error('Call initiation failed:', result.error);
        
        setError(result.error || 'The call could not be started.');
        return false;
      }
    } catch (error) {
      console.error('Error making call:', error);
      setError('Could not reach the server. Please check your connection and try again.');
      return false;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setCalling(true);

    try {
      let contactsToCall: { name: string; phone: string }[] = [];

      if (contacts.length > 0) {
        const selected = contacts.filter(c => c.selected);
        if (selected.length === 0) {
          setError("Select at least one contact");
          setCalling(false);
          return;
        }
        contactsToCall = selected.map(({ name, phone }) => ({ name, phone }));
      } else {
        // Manual entry fallback
        if (!manualName || !manualPhone) {
          setError("Enter name and phone");
          setCalling(false);
          return;
        }
        contactsToCall = [{ name: manualName, phone: manualPhone }];
      }

      setSuccess(`Initiating calls to ${contactsToCall.length} contact(s)...`);

      // Make calls to backend
      let successCount = 0;
      for (const contact of contactsToCall) {
        const success = await makeCallToBackend(contact, contactsToCall.length === 1);
        if (success) {
          successCount++;
          // The live call has replaced this page.
          if (contactsToCall.length === 1) return;
          // Unticked once called, so trying the failed ones again does not call this person twice.
          setContacts(cs => cs.map(c => (c.name === contact.name && c.phone === contact.phone ? { ...c, selected: false } : c)));
        }
        // Small delay between calls
        await new Promise(resolve => setTimeout(resolve, 1000));
      }

      if (successCount > 0 && successCount < contactsToCall.length) {
        // Stay open, so the reason for the failed ones can be read.
        setSuccess(`Started ${successCount} of ${contactsToCall.length} calls. The others failed:`);
      } else if (successCount > 0) {
        setSuccess(`Successfully initiated ${successCount} call(s)!`);
        setTimeout(() => {
          if (!closed.current) navigate('/analytics#recent');
        }, 2000);
      } else {
        // makeCallToBackend has already shown the specific reason.
        setSuccess("");
      }

    } catch (error) {
      console.error('Error in handleSubmit:', error);
      setError("An error occurred while making calls. Please try again.");
    } finally {
      setCalling(false);
    }
  };

  // Filtered contacts for search
  const filteredContacts = search.trim()
    ? contacts.filter(c =>
        c.name.toLowerCase().includes(search.toLowerCase()) ||
        c.phone.includes(search)
      )
    : contacts;

  const selectedCount = contacts.filter(c => c.selected).length;
  const voice = GOOGLE_TTS_VOICES.find(v => v.id === selectedVoice)!;
  const label = "mb-2 block text-sm font-medium";

  return (
    <Page title="Start a call" subtitle="Choose what to ask, then who to call.">
      <form onSubmit={handleSubmit}>
        <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section className="panel">
            <h2 className="display mb-3 text-2xl">What to ask</h2>

            {userModules?.length === 0 ? (
              <p className="notice mb-3.5">You have no voice modules yet. <Link to="/modules/new" className="text-cobalt underline underline-offset-3">Create one first</Link></p>
            ) : (
              <label className="mb-3.5 block">
                <span className={label}>Voice module</span>
                <select
                  className="field"
                  value={selectedModule?.id ?? ''}
                  onChange={e => { setSelectedModule(userModules?.find(m => m.id === e.target.value) ?? null); setError(''); }}
                  disabled={!userModules}
                >
                  <option value="" disabled>{userModules ? 'Select a module' : modulesFailed ? 'Could not load modules' : 'Loading...'}</option>
                  {userModules?.map(m => <option key={m.id} value={m.id}>{m.name} ({m.questions?.length || 0} {m.questions?.length === 1 ? 'question' : 'questions'})</option>)}
                </select>
              </label>
            )}
            {modulesFailed && <p role="alert" className="notice notice-error mb-3.5">Your modules could not be loaded. Please reload the page.</p>}

            <label className="mb-3.5 block">
              <span className={label}>Language</span>
              <select className="field" value={selectedLanguage} onChange={e => setSelectedLanguage(e.target.value)}>
                {LANGUAGES.map(l => <option key={l.id} value={l.id} disabled={!l.available}>{l.name}{l.available ? '' : ' (soon)'}</option>)}
              </select>
            </label>
            {selectedLanguage === 'hindi' && (
              <p className="notice mb-3.5"><span className="font-medium">Hindi language selected.</span> Vok.AI will greet, confirm and say goodbye in Hindi. Please make sure your module's questions are in Hindi too.</p>
            )}

            <label className="block">
              <span className={label}>Voice</span>
              <select className="field" value={selectedVoice} onChange={e => { setSelectedVoice(e.target.value); stopDemo(); }}>
                {GOOGLE_TTS_VOICES.map(v => <option key={v.id} value={v.id}>{v.name}, {v.gender}, {v.description}</option>)}
              </select>
            </label>
            <button type="button" className="text-btn mt-1 px-0" onClick={() => playDemo(voice.id)}>
              {playingVoice ? `Stop ${voice.name}'s sample` : 'Play a voice sample'}
            </button>
          </section>

          <section className="panel min-w-0">
            <div className="mb-3.5 flex flex-wrap items-center gap-x-3">
              <h2 className="display mr-auto text-2xl">Who to call</h2>
              <a className="text-btn px-0" href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`} download="contacts_template.csv">Download CSV template</a>
            </div>

            <div onDrop={handleDrop} onDragOver={handleDragOver} onDragLeave={handleDragLeave}>
              <input type="file" accept=".csv" ref={fileInputRef} onChange={handleFileChange} className="hidden" />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`min-h-16 w-full rounded-[9px] border-[1.5px] border-dashed px-4 ${dragActive ? 'border-cobalt bg-tint' : 'border-[#8fa0b8] bg-[#f5f8fd] hover:bg-tint'}`}
              >
                Drop a CSV file here, or click to choose one
              </button>
            </div>

            {contacts.length > 0 ? (
              <>
                <div className="mt-3.5 mb-1.5 flex flex-wrap items-center gap-3">
                  <span className="mr-auto font-medium">{selectedCount} of {contacts.length} selected</span>
                  <input type="search" aria-label="Search contacts" placeholder="Search contacts" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} className="field min-h-10 w-44" />
                </div>
                <div className="max-h-52 overflow-y-auto">
                  {filteredContacts.length > 0 ? (
                    <label className="flex min-h-10 cursor-pointer items-center gap-3.5 border-t border-line">
                      <input type="checkbox" className="ml-1 size-4.5 accent-cobalt" checked={filteredContacts.every(c => c.selected)} onChange={e => handleSelectAll(e.target.checked)} />
                      Select all
                    </label>
                  ) : <p className="border-t border-line py-3 text-sub">No contacts found.</p>}
                  {filteredContacts.map(c => {
                    const idx = contacts.indexOf(c);
                    return (
                      <label key={idx} className="flex min-h-10 cursor-pointer items-center gap-3.5 border-t border-line">
                        <input type="checkbox" className="ml-1 size-4.5 shrink-0 accent-cobalt" checked={c.selected} onChange={e => handleContactSelect(idx, e.target.checked)} />
                        <span className="mr-auto min-w-0 [overflow-wrap:anywhere]">{c.name || 'No name'}</span>
                        <span className="text-sm text-sub">{c.phone}</span>
                      </label>
                    );
                  })}
                </div>
                <button type="button" className="text-btn px-0" onClick={() => { setContacts([]); setSearch(''); }}>Clear the list and enter one by hand</button>
              </>
            ) : (
              <fieldset className="mt-5">
                <legend className="mb-3 text-sub">Or enter one contact by hand</legend>
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <label><span className={label}>Name</span><input type="text" className="field" value={manualName} onChange={e => setManualName(e.target.value)} /></label>
                  <label><span className={label}>Phone number</span><input type="tel" className="field" value={manualPhone} onChange={e => setManualPhone(e.target.value)} /></label>
                </div>
              </fieldset>
            )}
          </section>
        </div>

        <div className="panel mt-4 px-6 py-4.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <button type="button" className="pill" onClick={handleSimulate} disabled={calling || !selectedModule}>Run a simulated call</button>
            <button type="submit" className="pill pill-light border border-field disabled:border-transparent disabled:bg-[#e6ebf2]" disabled={calling || !selectedModule || !!callingBlocked}>{calling ? 'Starting...' : 'Place real calls'}</button>
            <span className="text-sm text-sub">{callingBlocked ?? (selectedModule || !userModules ? '' : 'Select a voice module to continue.')}</span>
          </div>
          {success && <p role="status" className="notice notice-good mt-3.5">{success}</p>}
          {error && <p role="alert" className="notice notice-error mt-3.5">{error}</p>}
        </div>
      </form>
    </Page>
  );
};

export default StartCallPage;
