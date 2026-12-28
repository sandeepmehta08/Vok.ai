import React, { useEffect, useRef } from "react";

export interface Question {
  title: string;
  text: string;
  action: string;
  run: () => void;
}

/** Asks before something is deleted. Escape or a click outside means no. */
const Confirm: React.FC<{ question: Question | null; onClose: () => void }> = ({ question, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (question) ref.current?.showModal();
  }, [question]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-text"
      className="panel m-auto w-[min(400px,calc(100%-32px))] text-ink backdrop:bg-ink/45"
      onClose={onClose}
      onClick={event => { if (event.target === ref.current) ref.current.close(); }}
    >
      {/* A click on the dialog itself, not on this, is a click on the space around it. */}
      <div className="-m-[clamp(16px,1.6vw,22px)] p-[clamp(16px,1.6vw,22px)]">
        <h2 id="confirm-title" className="display text-2xl [overflow-wrap:anywhere]">{question?.title}</h2>
        <p id="confirm-text" className="mt-2 mb-5 leading-normal text-sub">{question?.text}</p>
        <div className="flex flex-wrap justify-end gap-2.5">
          <button type="button" className="pill pill-light border border-field" onClick={() => ref.current?.close()} autoFocus>Cancel</button>
          <button type="button" className="pill bg-no hover:bg-[#8c2620]" onClick={() => { ref.current?.close(); question?.run(); }}>{question?.action}</button>
        </div>
      </div>
    </dialog>
  );
};

export default Confirm;
