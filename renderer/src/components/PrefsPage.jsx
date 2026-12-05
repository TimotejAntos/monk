import React, { useEffect, useState } from 'react';
import { Plus, X, Globe, AppWindow, Ban, ShieldCheck, Lock, Target, ScrollText, PanelTop, Activity, KeyRound, Check, ExternalLink, UserRound } from 'lucide-react';
import { CATEGORIES, LOG_CATEGORIES, categoryOf } from '../../../core/categories.js';
import { SUGGESTED_DISTRACTIONS } from '../../../core/prefs.js';
import { getPrefs, setPref, addRule, removeRule, onPrefs, keyStatus, saveKey, removeKey, setSetting } from '../api.js';

const PROVIDERS = [
  { id: 'openai', name: 'OpenAI', placeholder: 'sk-proj-…', link: 'https://platform.openai.com/api-keys', models: 'Nano or Luna for summaries' },
  { id: 'anthropic', name: 'Claude (Anthropic)', placeholder: 'sk-ant-…', link: 'https://console.anthropic.com/settings/keys', models: 'Claude Haiku for summaries' },
];

// Your own AI key: pasted here, checked with a free call, stored encrypted on this PC only.
function KeyCard() {
  const [status, setStatus] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    const load = () => keyStatus().then(setStatus);
    load();
    return onPrefs(load);
  }, []);
  if (!status) return null;
  const save = async (id) => {
    setBusy(id);
    setErrors((e) => ({ ...e, [id]: null }));
    const res = await saveKey(id, drafts[id] || '');
    setBusy(null);
    if (!res.ok) return setErrors((e) => ({ ...e, [id]: res.error }));
    setDrafts((d) => ({ ...d, [id]: '' }));
    setStatus(res.status);
  };
  const remove = async (id) => setStatus(await removeKey(id));
  return (
    <section className="pref-card key-card">
      <div className="pref-card-head">
        <span className="pref-badge is-violet"><KeyRound size={16} /></span>
        <div>
          <h2 className="pref-h">Your AI key</h2>
          <p className="pref-note">Summaries, the AI sorter and daily reports use your own key, so the AI company bills you directly: usually a few cents a month. The key is checked, then stored encrypted on this PC. Monk works without one, with simple offline summaries.</p>
        </div>
      </div>
      {PROVIDERS.map((p) => {
        const st = status[p.id] || {};
        return (
          <div className="key-row" key={p.id}>
            <div className="key-top">
              <span className="pref-title">{p.name}</span>
              {st.set ? (
                <span className="key-ok"><Check size={13} strokeWidth={3} /> Connected · ••••{st.last4}{st.source === 'env' ? ' (from .env)' : ''}</span>
              ) : (
                <a className="key-link" href={p.link} target="_blank" rel="noreferrer">Get a key <ExternalLink size={12} /></a>
              )}
            </div>
            {st.set ? (
              <div className="key-actions">
                <span className="pref-note">Used for: {p.models}{status.provider === p.id ? ' · active now' : ''}</span>
                {st.source !== 'env' && <button className="btn-ghost key-remove" onClick={() => remove(p.id)}>Remove</button>}
              </div>
            ) : (
              <form className="add-rule" style={{ '--tone': 'var(--accent)' }} onSubmit={(e) => { e.preventDefault(); save(p.id); }}>
                <input className="log-input" type="password" autoComplete="off" spellCheck={false} placeholder={p.placeholder}
                  value={drafts[p.id] || ''} onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))} aria-label={`${p.name} API key`} />
                <button type="submit" className="add-go" disabled={busy === p.id || !(drafts[p.id] || '').trim()}>{busy === p.id ? 'Checking…' : 'Save key'}</button>
                {errors[p.id] && <p className="log-error">{errors[p.id]}</p>}
              </form>
            )}
          </div>
        );
      })}
      {status.openai?.set && status.anthropic?.set && <p className="pref-note">Both are set: Claude is used.</p>}
    </section>
  );
}

function YouCard({ settings }) {
  const [name, setName] = useState(settings.userName || '');
  const [startAtLogin, setStart] = useState(Boolean(settings.startAtLogin));
  useEffect(() => { setName(settings.userName || ''); setStart(Boolean(settings.startAtLogin)); }, [settings.userName, settings.startAtLogin]);
  return (
    <section className="pref-card">
      <div className="pref-card-head">
        <span className="pref-badge is-violet"><UserRound size={16} /></span>
        <div><h2 className="pref-h">You</h2></div>
      </div>
      <Row title="Your name" note="Used in the greeting on the Overview. Leave it empty for no name.">
        <input className="log-input name-input" value={name} maxLength={40} placeholder="Your name"
          onChange={(e) => setName(e.target.value)} onBlur={() => setSetting('userName', name)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </Row>
      <Row title="Start with Windows" note={settings.packaged ? 'Monk starts in the tray when you log in, so no hour is missed.' : 'Works in the installed app only.'}>
        <Switch checked={startAtLogin} onChange={(v) => { setStart(v); setSetting('startAtLogin', v); }} label="Start with Windows" />
      </Row>
    </section>
  );
}

function Switch({ checked, onChange, label }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span className="switch-track"><span className="switch-thumb" /></span>
    </label>
  );
}

function Row({ title, note, children }) {
  return (
    <div className="pref-row">
      <div className="pref-text">
        <p className="pref-title">{title}</p>
        {note && <p className="pref-note">{note}</p>}
      </div>
      <div className="pref-control">{children}</div>
    </div>
  );
}

function Seg({ value, options, onChange, label }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={value === o.value} className={`seg-btn ${value === o.value ? 'is-on' : ''}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function RuleList({ rules, onRemove, empty }) {
  if (!rules.length) return <p className="rule-empty">{empty}</p>;
  return (
    <ul className="rule-list">
      {rules.map((r) => {
        const cat = categoryOf(r.category);
        return (
          <li key={r.id} style={{ '--cat': cat.color }}>
            <span className="rule-icon">{r.kind === 'domain' ? <Globe size={15} /> : <AppWindow size={15} />}</span>
            <span className="rule-value">{r.value}</span>
            <span className="rule-kind">{r.kind === 'domain' ? 'Website and its subdomains' : 'App'}</span>
            <span className="rule-cat"><span className="swatch" style={{ background: cat.color }} />{cat.label}</span>
            <button className="icon-btn" onClick={() => onRemove(r.id)} aria-label={`Remove ${r.value}`}><X size={16} /></button>
          </li>
        );
      })}
    </ul>
  );
}

function AddRule({ placeholder, button, onAdd, tone }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onAdd(value);
      setValue('');
    } catch (err) {
      setError((err.message || String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="add-rule" onSubmit={submit} style={{ '--tone': tone }}>
      <input className="log-input" value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} maxLength={120} />
      <button type="submit" className="add-go" disabled={busy || !value.trim()}><Plus size={16} /> {button}</button>
      {error && <p className="log-error">{error}</p>}
    </form>
  );
}

export default function PrefsPage({ settings, onSendTitles, onModel, paused, onTogglePause }) {
  const [prefs, setPrefs] = useState(null);
  const [workCat, setWorkCat] = useState('ai');
  const [flash, setFlash] = useState(null);

  useEffect(() => {
    const load = () => getPrefs().then(setPrefs);
    load();
    return onPrefs(load);
  }, []);

  if (!prefs) return <div className="page" />;
  const distractions = prefs.userRules.filter((r) => r.category === 'entertainment');
  const work = prefs.userRules.filter((r) => r.category !== 'entertainment');
  const have = new Set(prefs.userRules.map((r) => r.value));

  const add = async (input, category) => {
    const res = await addRule(input, category);
    setPrefs(await getPrefs());
    if (res?.changed) setFlash(`Done. ${res.changed} saved ${res.changed === 1 ? 'note was' : 'notes were'} re-sorted.`);
    else setFlash(null);
  };
  const remove = async (id) => {
    await removeRule(id);
    setPrefs(await getPrefs());
  };
  const set = async (key, value) => {
    setPrefs((p) => ({ ...p, [key]: value }));
    await setPref(key, value);
  };

  return (
    <div className="page">
      <div className="page-inner is-wide">
        <header className="page-head">
          <h1 className="day-title">Preferences</h1>
          <p className="page-sub">What counts as work, what counts as a distraction, and how Monk behaves.</p>
        </header>

        <div className="pref-cols">
        <div className="pref-col">
        <section className="pref-card">
          <div className="pref-card-head">
            <span className="pref-badge is-bad"><Ban size={16} /></span>
            <div>
              <h2 className="pref-h">Always a distraction</h2>
              <p className="pref-note">These count as distraction everywhere, and during a focus session Monk asks about them. Your list beats every built-in rule and the AI.</p>
            </div>
          </div>
          <AddRule placeholder="A website (instagram.com) or an app (Steam)" button="Add distraction" tone="var(--c-distract)" onAdd={(v) => add(v, 'entertainment')} />
          {SUGGESTED_DISTRACTIONS.some((d) => !have.has(d)) && (
            <div className="suggest">
              <span className="suggest-label">Quick add</span>
              {SUGGESTED_DISTRACTIONS.filter((d) => !have.has(d)).map((d) => (
                <button key={d} className="cat-chip" onClick={() => add(d, 'entertainment')}><Plus size={13} /> {d}</button>
              ))}
            </div>
          )}
          <RuleList rules={distractions} onRemove={remove} empty="Nothing yet. Add the sites that pull you away most." />
        </section>

        <section className="pref-card">
          <div className="pref-card-head">
            <span className="pref-badge is-ok"><ShieldCheck size={16} /></span>
            <div>
              <h2 className="pref-h">Always work</h2>
              <p className="pref-note">Never a distraction, even if a built-in rule says so. For example, studio.youtube.com as Design & video.</p>
            </div>
          </div>
          <div className="cat-chips" role="radiogroup" aria-label="Category for work items">
            {LOG_CATEGORIES.map((k) => (
              <button key={k} role="radio" aria-checked={workCat === k} className={`cat-chip ${workCat === k ? 'is-on' : ''}`} style={{ '--cat': CATEGORIES[k].color }} onClick={() => setWorkCat(k)}>
                <span className="swatch" style={{ background: CATEGORIES[k].color }} />
                {CATEGORIES[k].label}
              </button>
            ))}
          </div>
          <AddRule placeholder="A website or an app that is always work" button={`Add as ${categoryOf(workCat).label}`} tone={categoryOf(workCat).color} onAdd={(v) => add(v, workCat)} />
          <RuleList rules={work} onRemove={remove} empty="Nothing yet." />
        </section>

        {flash && <p className="pref-flash">{flash}</p>}
        </div>

        <div className="pref-col">
        <KeyCard />
        <YouCard settings={settings} />
        <section className="pref-card">
          <div className="pref-card-head">
            <span className="pref-badge is-violet"><Target size={16} /></span>
            <div><h2 className="pref-h">Focus sessions</h2></div>
          </div>
          <Row title="Ask about distractions" note="A small pop-up asks “Is this a distraction?” when one opens during a focus session.">
            <Switch checked={prefs.guardEnabled} onChange={(v) => set('guardEnabled', v)} label="Ask about distractions" />
          </Row>
          <Row title="Ask after" note="A quick pass shorter than this is left alone.">
            <Seg label="Ask after" value={Number(prefs.guardGraceSec)} onChange={(v) => set('guardGraceSec', v)} options={[3, 6, 10, 20].map((s) => ({ value: s, label: `${s} s` }))} />
          </Row>
        </section>

        <section className="pref-card">
          <div className="pref-card-head">
            <span className="pref-badge is-violet"><ScrollText size={16} /></span>
            <div><h2 className="pref-h">Daily report</h2></div>
          </div>
          <Row title="Write it automatically at" note={`Once a day, if you tracked at least 1 hour. It opens on its own. Model: ${prefs.reportModel || 'needs an API key'}.`}>
            <Seg label="Report time" value={prefs.reportTime || null} onChange={(v) => set('reportTime', v)} options={[{ value: null, label: 'Off' }, ...['17:00', '18:00', '19:00', '20:00'].map((t) => ({ value: t, label: t }))]} />
          </Row>
        </section>

        <section className="pref-card">
          <div className="pref-card-head">
            <span className="pref-badge is-violet"><PanelTop size={16} /></span>
            <div><h2 className="pref-h">Floating bar</h2></div>
          </div>
          <Row title="Show the floating bar" note="A small strip over every app: what you are on, for how long, today's total, and the running focus or break. Drag it anywhere. Drag its right edge to make it longer or shorter.">
            <Switch checked={prefs.widget} onChange={(v) => set('widget', v)} label="Show the floating bar" />
          </Row>
        </section>

        <section className="pref-card">
          <div className="pref-card-head">
            <span className="pref-badge is-violet"><Activity size={16} /></span>
            <div><h2 className="pref-h">Tracking and AI</h2></div>
          </div>
          <Row title="Tracking" note={paused ? 'Paused. Nothing is recorded.' : 'On. The window in front is recorded.'}>
            <Switch checked={!paused} onChange={() => onTogglePause()} label="Tracking" />
          </Row>
          <Row title="Send titles to AI" note={<><Lock size={12} /> {settings.sendTitles ? 'App, window title and domain are sent.' : 'Only app names and minutes are sent.'}</>}>
            <Switch checked={settings.sendTitles} onChange={onSendTitles} label="Send titles to AI" />
          </Row>
          {settings.models?.length > 1 && (
            <Row title="Model for summaries" note={settings.models.find((m) => m.id === settings.model)?.note}>
              <Seg label="Model" value={settings.model} onChange={onModel} options={settings.models.map((m) => ({ value: m.id, label: m.label }))} />
            </Row>
          )}
        </section>
        </div>
        </div>
      </div>
    </div>
  );
}
