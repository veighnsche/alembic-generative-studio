import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ASSISTANT_PROMPT_KEY, DEFAULT_ASSISTANT_PROMPT } from '../../agent/prompts';
import { getSetting, setSetting } from '../../db/repo';
import { useUI } from '../../store/ui';

/** Lets the user rewrite the assistant's instructions (for all projects). */
export function AssistantPromptSection() {
  // null = nothing saved, undefined = still loading
  const saved = useLiveQuery(async () => (await getSetting<string>(ASSISTANT_PROMPT_KEY)) ?? null, []);
  const [text, setText] = useState('');
  useEffect(() => {
    if (saved !== undefined) setText(saved ?? DEFAULT_ASSISTANT_PROMPT);
  }, [saved]);
  const current = saved ?? DEFAULT_ASSISTANT_PROMPT;

  // the default itself is not stored, so a newer version of the app can improve it
  const save = async (value: string) => {
    const own = value.trim() && value.trim() !== DEFAULT_ASSISTANT_PROMPT ? value.trim() : undefined;
    await setSetting(ASSISTANT_PROMPT_KEY, own);
    setText(own ?? DEFAULT_ASSISTANT_PROMPT);
    useUI.getState().toast(own ? 'Assistant prompt saved' : 'Using the built-in assistant prompt', 'success');
  };

  return (
    <section className="card p-5 text-sm">
      <h2 className="mb-1 font-semibold">Assistant prompt {saved ? <span className="text-xs font-normal text-muted">(your own)</span> : null}</h2>
      <p className="mb-3 text-xs text-muted">
        The chat assistant’s instructions, for all projects. The app still adds lines about the image model, current settings, presets and the project brief
        after this text.
      </p>
      <textarea className="input h-48 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} aria-label="Assistant prompt" />
      <div className="mt-2 flex gap-2">
        <button className="btn-primary" disabled={saved === undefined || text === current} onClick={() => void save(text)}>
          Save
        </button>
        <button className="btn-ghost" disabled={!saved && text === DEFAULT_ASSISTANT_PROMPT} onClick={() => void save(DEFAULT_ASSISTANT_PROMPT)}>
          Reset to default
        </button>
      </div>
    </section>
  );
}
