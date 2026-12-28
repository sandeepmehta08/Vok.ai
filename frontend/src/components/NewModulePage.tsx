import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import * as auth from "../lib/auth";
import { api } from "../lib/api";
import Page from "./ui/Page";

const NewModulePage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [moduleName, setModuleName] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [questions, setQuestions] = useState<string[]>([""]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [translating, setTranslating] = useState<number | null>(null);

  const addQuestion = () => {
    setQuestions([...questions, ""]);
  };

  const translateToHindi = async (index: number) => {
    const questionText = questions[index].trim();
    if (!questionText) {
      setError("Please enter a question before translating");
      setTimeout(() => setError(""), 3000);
      return;
    }

    setError("");
    setTranslating(index);
    try {
      const data = await api.translate(auth.getStoredToken() || '', questionText);
      if (data.success) updateQuestion(index, data.text);
      else setError(data.error || "Translation failed. Please try again.");
    } catch (err) {
      setError("Could not reach the server. Please try again.");
      setTimeout(() => setError(""), 3000);
      console.error("Translation error:", err);
    } finally {
      setTranslating(null);
    }
  };

  const removeQuestion = (index: number) => {
    if (questions.length > 1) {
      setQuestions(questions.filter((_, i) => i !== index));
    }
  };

  const updateQuestion = (index: number, value: string) => {
    // From the latest list, as a translation can arrive after other questions were edited.
    setQuestions(current => current.map((q, i) => (i === index ? value : q)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user) {
      setError("Please sign in to create a module");
      return;
    }

    if (!moduleName.trim()) {
      setError("Module name is required");
      return;
    }

    const validQuestions = questions.filter(q => q.trim());
    if (validQuestions.length === 0) {
      setError("At least one question is required");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const id = await auth.addVoiceModule(moduleName.trim(), validQuestions, systemPrompt.trim());
      navigate('/modules', { state: { created: id } });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to create module. Please try again.");
      console.error("Error creating module:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page title="New module" subtitle="Tell the AI what to ask, and how to sound." width={640}>
      <form onSubmit={handleSubmit} className="panel">
        <label className="mb-3.5 block">
          <span className="mb-2 block text-sm font-medium">Module name</span>
          <input type="text" className="field" value={moduleName} onChange={(e) => setModuleName(e.target.value)} placeholder="Real estate enquiry" disabled={loading} />
        </label>

        <label className="mb-3.5 block">
          <span className="mb-2 block text-sm font-medium">AI persona (optional)</span>
          <textarea rows={3} className="field resize-y py-3.5 leading-normal" value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} placeholder="You are a polite property advisor. Keep it short and friendly." disabled={loading} />
        </label>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">Questions</legend>
          {questions.map((question, index) => (
            <div key={index} className="mb-2.5 flex items-center gap-1 rounded-[9px] border border-field py-0.5 pr-2 focus-within:border-cobalt">
              <input
                type="text"
                aria-label={`Question ${index + 1}`}
                className="field-bare min-h-10 min-w-0 flex-1 rounded-[9px] pl-4.5"
                value={question}
                onChange={(e) => updateQuestion(index, e.target.value)}
                placeholder={`Question ${index + 1}`}
                disabled={loading || translating === index}
              />
              <button type="button" className="text-btn" onClick={() => translateToHindi(index)} disabled={loading || translating !== null || !question.trim()} aria-label={`Translate question ${index + 1} to Hindi`}>
                {translating === index ? 'Translating...' : 'Hindi'}
              </button>
              {questions.length > 1 && (
                <button type="button" className="text-btn text-sub" onClick={() => removeQuestion(index)} disabled={loading || translating !== null} aria-label={`Remove question ${index + 1}`}>Remove</button>
              )}
            </div>
          ))}
          <button type="button" className="text-btn mb-3.5 px-0" onClick={addQuestion} disabled={loading}>Add another question</button>
        </fieldset>

        {error && <p role="alert" className="notice notice-error mb-4">{error}</p>}
        <button type="submit" className="pill w-full" disabled={loading}>{loading ? 'Creating module...' : 'Create module'}</button>
      </form>
    </Page>
  );
};

export default NewModulePage;
