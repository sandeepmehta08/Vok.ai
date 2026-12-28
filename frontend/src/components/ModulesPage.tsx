import React, { useEffect, useState } from "react";
import * as auth from "../lib/auth";
import { useAuth } from "../contexts/AuthContext";
import { Link, useLocation } from "react-router-dom";
import Page from "./ui/Page";
import Confirm, { type Question } from "./ui/Confirm";

type QuestionObject = {
  question: string;
  order: number;
  required: boolean;
  _id?: string;
};

const ModulesPage: React.FC = () => {
  const { user } = useAuth();
  const [modules, setModules] = useState<auth.VoiceModule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ [moduleId: string]: number | null }>({});
  const [editValue, setEditValue] = useState<{ [moduleId: string]: string }>({});
  const [newQuestion, setNewQuestion] = useState<{ [moduleId: string]: string }>({});
  const [confirming, setConfirming] = useState<Question | null>(null);
  const [saving, setSaving] = useState<{ [moduleId: string]: boolean }>({});
  const created: string | undefined = useLocation().state?.created;
  const [selectedModule, setSelectedModule] = useState<string | null>(created ?? null);

  const fetchModules = async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const mods = await auth.getUserModules();
      setModules(mods.sort((a, b) => b.createdAt - a.createdAt));
    } catch (err) {
      console.error('Error fetching modules:', err);
      setError("Failed to load modules.");
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchModules();
    // eslint-disable-next-line
  }, [user]);

  const handleDelete = async (id: string) => {
    if (!id) {
      setError("Invalid module ID");
      return;
    }

    setError("");
    setDeleting(id);
    try {
      await auth.deleteVoiceModule(id);
      setModules(modules => modules.filter(m => m.id !== id));
      if (selectedModule === id) {
        setSelectedModule(null);
      }
    } catch (error) {
      console.error('Failed to delete module:', error);
      setError(`Failed to delete module: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
    setDeleting(null);
  };

  /** Save a module's questions; on failure keep the old ones and say so. */
  const saveQuestions = async (mod: auth.VoiceModule, questions: QuestionObject[]) => {
    setError("");
    setSaving(s => ({ ...s, [mod.id!]: true }));
    try {
      // Renumbered so that a question added after a deletion still comes last.
      const updated = questions.map((q, order) => ({ ...q, order }));
      await auth.updateVoiceModule(mod.id!, { questions: updated });
      setModules(ms => ms.map(m => m.id === mod.id ? { ...m, questions: updated } : m));
      return true;
    } catch (err) {
      setError(`Could not save the change: ${err instanceof Error ? err.message : 'unknown error'}`);
      return false;
    } finally {
      setSaving(s => ({ ...s, [mod.id!]: false }));
    }
  };

  // Save edited question
  const saveEdit = async (mod: auth.VoiceModule, idx: number) => {
    const currentQuestion = mod.questions[idx].question;
    const value = editValue[mod.id!]?.trim();
    if (!value || value === currentQuestion) {
      setEditing(e => ({ ...e, [mod.id!]: null }));
      return;
    }
    const updated = mod.questions.map((q, i) => (i === idx ? { ...q, question: value } : q));
    if (await saveQuestions(mod, updated)) setEditing(e => ({ ...e, [mod.id!]: null }));
  };

  // Delete question
  const deleteQuestion = async (mod: auth.VoiceModule, idx: number) => {
    if (mod.questions.length === 1) return; // Prevent deleting last question
    if (await saveQuestions(mod, mod.questions.filter((_, i) => i !== idx))) {
      setEditing(e => ({ ...e, [mod.id!]: null })); // positions have shifted
    }
  };

  // Add new question
  const addQuestion = async (mod: auth.VoiceModule) => {
    if (!newQuestion[mod.id!] || !newQuestion[mod.id!].trim()) return;
    const newQuestionObj = {
      question: newQuestion[mod.id!].trim(),
      order: mod.questions.length,
      required: true
    };
    if (await saveQuestions(mod, [...mod.questions, newQuestionObj])) {
      setNewQuestion(nq => ({ ...nq, [mod.id!]: "" }));
    }
  };

  const mod = modules.find(m => m.id === selectedModule) ?? modules[0];
  const createLink = <Link to="/modules/new" className="pill pill-light">Create module</Link>;

  if (loading || !mod) {
    return (
      <Page title="Voice modules" subtitle="The questions Vok.AI asks on each call." action={!loading && !error && createLink}>
        <div className="panel text-center">
          {loading ? <p className="py-10 text-sub">Loading your modules...</p> : error ? (
            <>
              <p role="alert" className="notice notice-error mx-auto mb-4 w-fit">{error}</p>
              <button type="button" className="pill" onClick={fetchModules}>Try again</button>
            </>
          ) : (
            <div className="py-8">
              <h2 className="display text-2xl">No modules yet</h2>
              <p className="mt-2 mb-6 text-sub">Create your first voice module, then use it to start calling.</p>
              <Link to="/modules/new" className="pill">Create your first module</Link>
            </div>
          )}
        </div>
      </Page>
    );
  }

  const id = mod.id!;
  const busy = saving[id];
  const startEdit = (i: number) => {
    setEditing(e => ({ ...e, [id]: i }));
    setEditValue(ev => ({ ...ev, [id]: mod.questions[i].question }));
  };
  const stopEdit = () => setEditing(e => ({ ...e, [id]: null }));

  return (
    <Page title="Voice modules" subtitle="The questions Vok.AI asks on each call." action={createLink}>
      {error && <p role="alert" className="notice notice-error mb-4">{error}</p>}
      <div className="grid items-start gap-3 md:grid-cols-[minmax(240px,1fr)_minmax(0,3fr)]">
        <div className="panel max-h-[calc(100svh-170px)] overflow-y-auto p-2">
          {modules.map(m => (
            <button
              key={m.id}
              type="button"
              aria-pressed={m.id === id}
              onClick={() => setSelectedModule(m.id!)}
              className={`block w-full rounded-[9px] px-3.5 py-2.5 text-left ${m.id === id ? 'bg-tint' : 'hover:bg-[#f5f8fd]'}`}
            >
              <span className="block text-base font-medium [overflow-wrap:anywhere]">{m.name}</span>
              <span className="text-sm text-sub">{m.questions.length} {m.questions.length === 1 ? 'question' : 'questions'}, {new Date(m.createdAt).toLocaleDateString()}</span>
            </button>
          ))}
        </div>

        <div className="panel min-w-0">
          <div className="mb-3.5 flex flex-wrap items-center gap-3">
            <h2 className="display mr-auto text-2xl [overflow-wrap:anywhere]">{mod.name}</h2>
            <Link to={`/call?module=${id}`} className="pill">Use for a call</Link>
          </div>
          {mod.systemPrompt && <p className="notice mb-3.5 whitespace-pre-wrap"><span className="font-medium">AI persona:</span> {mod.systemPrompt}</p>}

          <ol className="overflow-y-auto md:max-h-[calc(100svh-390px)] md:min-h-40">
            {mod.questions.map((q: QuestionObject, i) => (
              <li key={q._id ?? i} className="flex flex-wrap items-center gap-x-3.5 border-t border-line py-0.5">
                {editing[id] === i ? (
                  <form className="flex w-full flex-wrap items-center gap-2 py-1" onSubmit={e => { e.preventDefault(); saveEdit(mod, i); }}>
                    <input
                      type="text"
                      aria-label={`Question ${i + 1}`}
                      className="field min-w-0 flex-[1_1_220px]"
                      value={editValue[id] ?? q.question}
                      onChange={e => setEditValue(ev => ({ ...ev, [id]: e.target.value }))}
                      onKeyDown={e => { if (e.key === 'Escape') stopEdit(); }}
                      autoFocus
                    />
                    <button type="submit" className="text-btn" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
                    <button type="button" className="text-btn text-sub" onClick={stopEdit}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <span className="text-sub">{i + 1}</span>
                    <span className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{q.question}</span>
                    <span className="ml-auto flex">
                      <button type="button" className="text-btn" aria-label={`Edit question ${i + 1}`} onClick={() => startEdit(i)}>Edit</button>
                      <button
                        type="button"
                        className="text-btn text-no"
                        aria-label={`Delete question ${i + 1}`}
                        onClick={() => setConfirming({ title: 'Delete this question?', text: q.question, action: 'Delete question', run: () => deleteQuestion(mod, i) })}
                        disabled={mod.questions.length === 1 || busy}
                        title={mod.questions.length === 1 ? "At least one question required" : undefined}
                      >
                        Delete
                      </button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ol>

          <form className="mt-3.5 flex gap-2.5" onSubmit={e => { e.preventDefault(); addQuestion(mod); }}>
            <input
              type="text"
              aria-label="New question"
              className="field min-w-0"
              placeholder="Add a question"
              value={newQuestion[id] ?? ""}
              onChange={e => setNewQuestion(nq => ({ ...nq, [id]: e.target.value }))}
              disabled={busy}
            />
            <button type="submit" className="pill" disabled={busy || !newQuestion[id]?.trim()}>Add</button>
          </form>
          <button type="button" className="text-btn mt-2.5 px-0 text-no" onClick={() => setConfirming({ title: `Delete ${mod.name}?`, text: 'Its questions will no longer be available for new calls. Calls you have already made stay in Analytics.', action: 'Delete module', run: () => handleDelete(id) })} disabled={deleting === id}>
            {deleting === id ? 'Deleting...' : 'Delete module'}
          </button>
        </div>
      </div>
      <Confirm question={confirming} onClose={() => setConfirming(null)} />
    </Page>
  );
};

export default ModulesPage;
