// Voice settings. Whisper is off on a fresh
// install, and the mic uses Apple's speech. Turning it on opens the setup: pick a model, download it (with its check), ready.
// w: the app's whisper object (mac/core.swift WhisperSetup.json): { on, model, preset, models: [{ key, name, mb }], job }.
// setup: the page's open setup (S.whisperSetup): null, or { pick, getting } (getting: the model whose download was started here).

// The setup's words for each model the app offers, by its key: [dots of 3, word].
export const MODEL_FACTS = {
  small: { speed: [3, 'Fast'], accuracy: [2, 'Good'] },
  turbo: { speed: [2, 'Slower'], accuracy: [3, 'Best'] },
};

// Which step to draw: 'rest' (the switch and the model), 'pick', 'download' (also while checking, or when it failed) or 'done'.
export function whisperStep(w, setup) {
  if (!w) return null;
  if (w.job) return 'download'; // a download runs, or failed, even when the setup was closed meanwhile
  if (!setup) return 'rest';
  if (setup.getting && w.model === setup.getting) return 'done';
  return 'pick';
}

// The progress line: "112 of 220 MB" and the share, 0 to 100.
export function progressOf(job, models = []) {
  const total = job?.total || (models.find(m => m.key === job?.model)?.mb ?? 0) * 1e6;
  const got = Math.min(job?.got ?? 0, total);
  return { mb: `${Math.round(got / 1e6)} of ${Math.round(total / 1e6)} MB`, pct: total ? Math.floor((got / total) * 100) : 0 };
}

export const modelOf = (w, key) => w?.models?.find(m => m.key === key) ?? null;
