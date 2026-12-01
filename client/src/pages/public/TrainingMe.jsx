// Veřejná osobní stránka účastníka školení.
// URL: /skoleni/:slug/me/:token
// Flow:
//   1. GET /me/:token → payload se stavem.
//   2. Pokud !has_password → "Nastav heslo" formulář.
//   3. Pokud has_password && !authed → "Přihlas se" formulář.
//   4. Pokud authed → velký formulář se dvěma úkoly + autosave.

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { trainings as api } from '../../api.js';

const fmtDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  const dow = ['ne','po','út','st','čt','pá','so'][d.getDay()];
  return `${dow} ${d.getDate()}. ${d.getMonth()+1}. ${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')}`;
};

function useCountdown(deadline) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  if (!deadline) return { expired: false, label: '—', tone: 'amber' };
  const ms = new Date(deadline).getTime() - now;
  if (ms <= 0) return { expired: true, label: 'termín uplynul', tone: 'gray' };
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  let label;
  if (d > 0) label = `zbývá ${d} d ${h} h`;
  else if (h > 0) label = `zbývá ${h} h ${m} min`;
  else label = `zbývá ${m} min`;
  return { expired: false, label, tone: ms < 24*3600_000 ? 'red' : 'amber' };
}

export default function TrainingMe() {
  const { slug, token } = useParams();
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    api.me(slug, token).then(setState).catch(err => {
      setLoadError(err.response?.status === 404 ? 'Odkaz je neplatný nebo kampaň už neexistuje.' : 'Nepodařilo se načíst.');
    }).finally(() => setLoading(false));
  }, [slug, token]);

  if (loading) return <PublicShell><div className="text-ink-500">Načítám…</div></PublicShell>;
  if (loadError) return <PublicShell><div className="text-red-600">{loadError}</div></PublicShell>;
  if (!state) return null;

  const { participant, training } = state;

  if (!participant.has_password) {
    return <PasswordSetup slug={slug} token={token} email={participant.email} training={training} onSuccess={setState} />;
  }
  if (!participant.authed) {
    return <PasswordLogin slug={slug} token={token} email={participant.email} training={training} onSuccess={setState} />;
  }
  return <TrainingForm slug={slug} token={token} state={state} onRefresh={setState} />;
}

function PublicShell({ children }) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-cream-50 to-cream-100 py-10 px-4">
      <div className="max-w-2xl mx-auto">
        <div className="text-center mb-5 text-[11px] tracking-widest uppercase text-brand-500 font-semibold">
          VITOM Školení
        </div>
        {children}
      </div>
    </div>
  );
}

function PasswordSetup({ slug, token, email, training, onSuccess }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (pw !== pw2) return setError('Hesla se neshodují.');
    if (pw.length < 8) return setError('Heslo musí mít alespoň 8 znaků.');
    setError(null); setSaving(true);
    try {
      const data = await api.setPassword(slug, token, pw);
      onSuccess(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Nepodařilo se uložit.');
    } finally { setSaving(false); }
  };

  return (
    <PublicShell>
      <div className="bg-white rounded-2xl border border-cream-200 p-6">
        <h1 className="text-xl font-medium text-ink-800 mb-1">Nastav si heslo</h1>
        <p className="text-sm text-ink-600 mb-5">
          {training.title}. Odkaz ti přišel na <strong>{email}</strong> — heslo chrání tvé
          rozpracované odpovědi, aby je nikdo jiný neviděl.
        </p>
        <form onSubmit={submit} className="space-y-3">
          <input
            type="password" required value={pw}
            onChange={e => setPw(e.target.value)}
            placeholder="Heslo (min. 8 znaků)"
            className="w-full border border-ink-300 rounded-lg px-3 py-2.5 text-sm"
          />
          <input
            type="password" required value={pw2}
            onChange={e => setPw2(e.target.value)}
            placeholder="Heslo pro ověření"
            className="w-full border border-ink-300 rounded-lg px-3 py-2.5 text-sm"
          />
          {error && <div className="text-xs text-red-600">{error}</div>}
          <button type="submit" disabled={saving} className="w-full bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm">
            {saving ? 'Ukládám…' : 'Uložit a pokračovat →'}
          </button>
        </form>
      </div>
    </PublicShell>
  );
}

function PasswordLogin({ slug, token, email, training, onSuccess }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(null); setSaving(true);
    try {
      const data = await api.login(slug, token, pw);
      onSuccess(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Heslo nesedí.');
    } finally { setSaving(false); }
  };

  return (
    <PublicShell>
      <div className="bg-white rounded-2xl border border-cream-200 p-6">
        <h1 className="text-xl font-medium text-ink-800 mb-1">Přihlas se</h1>
        <p className="text-sm text-ink-600 mb-5">
          {training.title}. Jsi přihlášen(a) jako <strong>{email}</strong>.
        </p>
        <form onSubmit={submit} className="space-y-3">
          <input
            type="password" required value={pw}
            onChange={e => setPw(e.target.value)}
            placeholder="Heslo"
            autoFocus
            className="w-full border border-ink-300 rounded-lg px-3 py-2.5 text-sm"
          />
          {error && <div className="text-xs text-red-600">{error}</div>}
          <button type="submit" disabled={saving} className="w-full bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm">
            {saving ? 'Přihlašuji…' : 'Pokračovat →'}
          </button>
        </form>
      </div>
    </PublicShell>
  );
}

// ─── Formulář ────────────────────────────────────────────────────────────

function TrainingForm({ slug, token, state, onRefresh }) {
  const { training, participant } = state;
  const [answers, setAnswers] = useState(participant.answers || {});
  const [savedAt, setSavedAt] = useState(null);
  const [saving, setSaving] = useState(false);
  const saveTimer = useRef(null);

  // Autosave — debounced 1.5 s po poslední změně.
  const scheduleSave = (next) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaving(true);
      try {
        const r = await api.save(slug, token, next);
        setAnswers(r.participant.answers);
        setSavedAt(new Date());
      } catch { /* silněí */ }
      finally { setSaving(false); }
    }, 1500);
  };

  const update = (patch) => {
    const next = { ...answers, ...patch };
    setAnswers(next);
    scheduleSave(next);
  };

  // Zajisti, že self je objekt, swot je objekt, plan je pole.
  const self = answers.self || {};
  const swot = answers.swot || {};
  const plan = Array.isArray(answers.plan) ? answers.plan : [];

  const updateSelf = (key, value) => update({ self: { ...self, [key]: value } });
  const updateSwot = (key, value) => update({ swot: { ...swot, [key]: value } });
  const updatePlan = (next) => update({ plan: next });

  const submit = async (task) => {
    if (!confirm(`Opravdu odeslat ${task === '1' ? 'sebehodnocení' : 'SWOT + plán'}? Po odeslání už to nejde upravit.`)) return;
    try {
      const r = await api.submit(slug, token, task);
      onRefresh(r);
    } catch (err) {
      alert(err.response?.data?.message || 'Nepodařilo se odeslat.');
    }
  };

  const task1Locked = training.task1_locked;
  const task2Locked = training.task2_locked;

  return (
    <PublicShell>
      <div className="bg-white rounded-2xl border border-cream-200 p-6 md:p-8">
        <div className="flex items-center justify-between gap-3 mb-1">
          <div className="text-[11px] tracking-widest uppercase text-brand-500 font-semibold">
            {training.title}
          </div>
          <SaveIndicator saving={saving} savedAt={savedAt} />
        </div>
        <h1 className="text-2xl font-medium text-ink-800 mb-4">Tvoje zpětná vazba a úkoly</h1>

        <div className="bg-brand-50 border border-brand-200 border-l-4 border-l-brand-500 rounded-lg p-4 mb-6">
          <div className="text-sm font-semibold text-brand-700 mb-1">⚠ Prosíme, věnuj tomu čas</div>
          <p className="text-sm text-brand-900 leading-relaxed m-0">
            Zajímá nás <strong>skutečné zamyšlení nad tvým oddělením</strong> — konkrétně popiš,
            co funguje, kde to vázne, a jaké kroky navrhuješ. Obecné fráze typu
            „zlepšíme komunikaci" nebo „budeme líp spolupracovat" nám moc nepomůžou.
            Z tvých odpovědí chceme pochopit, jak uvažuješ jako manažer, takže si prosím
            na vypracování vyhraď prostor — není to formalita.
          </p>
        </div>

        {/* ── Úkol 1 — intro + sebehodnocení ─────────────────────────────── */}
        <TaskBlock
          title="Otázka — co ti dalo školení?"
          subtitle="Uvědomil(a) sis něco? Jak hodláš vědomosti využít v praxi — konkrétně?"
          deadline={training.task1_deadline}
          locked={task1Locked}
          lockLabel={participant.task1_submitted_at ? 'Odesláno' : 'Deadline uplynul'}
        >
          <Textarea
            value={answers.intro || ''}
            onChange={v => update({ intro: v })}
            placeholder={'Napiš tři až pět konkrétních věcí, které sis uvědomil(a). Ne „bylo to zajímavé" — ale co přesně a jak to budeš dělat jinak od zítřka.'}
            rows={5}
            disabled={task1Locked}
          />
        </TaskBlock>

        <TaskBlock
          title="Úkol 1 · Sebehodnocení jako manažer"
          subtitle="Napiš hodnocení sebe sama — jak vnímáš sebe v manažerské roli. Buď upřímný(á)."
          deadline={training.task1_deadline}
          locked={task1Locked}
          lockLabel={participant.task1_submitted_at ? 'Odesláno' : 'Deadline uplynul'}
        >
          <Field label="Jak sebe vnímáš jako manažera?">
            <Textarea
              value={self.role || ''} onChange={v => updateSelf('role', v)}
              placeholder="Konkrétně: v čem jsi dobrý(á) manažer, kde naopak selháváš. Uveď situace z posledních tří měsíců."
              rows={5} disabled={task1Locked}
            />
          </Field>
          <Field label="Silné stránky">
            <Textarea
              value={self.strengths || ''} onChange={v => updateSelf('strengths', v)}
              placeholder="Co ti objektivně jde a tým to na tobě oceňuje?"
              rows={4} disabled={task1Locked}
            />
          </Field>
          <Field label="Slabé stránky">
            <Textarea
              value={self.weaknesses || ''} onChange={v => updateSelf('weaknesses', v)}
              placeholder="Kde děláš chyby? Buď upřímný(á) — nechceš se zlehčovat ani skrývat."
              rows={4} disabled={task1Locked}
            />
          </Field>
          <Field label="Největší příležitost pro tvůj růst">
            <Textarea
              value={self.opportunity || ''} onChange={v => updateSelf('opportunity', v)}
              placeholder="Konkrétní oblast — a jak ji chceš adresovat."
              rows={4} disabled={task1Locked}
            />
          </Field>
          <Field label="Jak už dnes pracuješ na rozvoji silných a minimalizaci slabých stránek?">
            <Textarea
              value={self.workingOn || ''} onChange={v => updateSelf('workingOn', v)}
              placeholder={'Ne „čtu knížky" — konkrétní akce, s kým, jak často, jaký je výsledek.'}
              rows={5} disabled={task1Locked}
            />
          </Field>
          {!task1Locked && (
            <div className="flex justify-end pt-2">
              <button onClick={() => submit('1')} className="bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 text-sm rounded-lg font-medium">
                Odeslat sebehodnocení →
              </button>
            </div>
          )}
        </TaskBlock>

        {/* ── Úkol 2 — SWOT + akční plán ─────────────────────────────────── */}
        <TaskBlock
          title="Úkol 2 · SWOT analýza tvého oddělení"
          subtitle="U každého písmene je stručná nápověda, co tam patří. Rozepiš se — čekáme konkrétní zhodnocení, ne body do odstavce."
          deadline={training.task2_deadline}
          locked={task2Locked}
          lockLabel={participant.task2_submitted_at ? 'Odesláno' : 'Deadline uplynul'}
        >
          <SwotItem letter="S" name="Strengths · silné stránky" color="emerald" hint="Co vám jde líp než konkurenci? V čem je oddělení objektivně silné? Jmenovitě — čísla, lidé, procesy, znalosti."
            value={swot.s || ''} onChange={v => updateSwot('s', v)}
            placeholder={'Např. „retention klíčových klientů za rok Y je 94 %, protože čtyři senioři drží know-how procesu X a klienti je znají jménem." — ne „jsme dobrý tým".'}
            disabled={task2Locked} />
          <SwotItem letter="W" name="Weaknesses · slabé stránky" color="coral" hint="Kde jste slabí? Co brzdí růst? Jmenovitě — procesy, lidé, nástroje, znalosti."
            value={swot.w || ''} onChange={v => updateSwot('w', v)}
            placeholder={'Např. „chybí nám senior na roli Z, projekty A a B klouzou o 6 týdnů proti plánu." — ne „máme málo kapacity".'}
            disabled={task2Locked} />
          <SwotItem letter="O" name="Opportunities · příležitosti" color="blue" hint="Co z vnějšku můžete využít — trhy, trendy, partneři, interní kanály? A jak konkrétně."
            value={swot.o || ''} onChange={v => updateSwot('o', v)}
            placeholder="Např. „poptávka po segmentu X vzrostla o 30 % YoY, můžeme do Q1 obsadit dva obchodníky."
            disabled={task2Locked} />
          <SwotItem letter="T" name="Threats · hrozby" color="red" hint="Co vás reálně ohrožuje? Konkurence, legislativa, odchod lidí, ztráta klíčového klienta?"
            value={swot.t || ''} onChange={v => updateSwot('t', v)}
            placeholder="Např. „klient A tvoří 38 % tržeb, kontrakt vyprší v Q2."
            disabled={task2Locked} />

          <div className="mt-6">
            <div className="text-sm font-medium text-ink-800 mb-1">Tvůj navrhovaný akční plán — co uděláš a do kdy</div>
            <p className="text-xs text-ink-600 mb-3">
              Přidej libovolný počet kroků. U každého napiš, co uděláš, a kdy to budeš mít hotové.
              Tím nám ukážeš, kolik toho stíháš do kdy.
            </p>
            <ActionPlan plan={plan} onChange={updatePlan} disabled={task2Locked} />
          </div>

          {!task2Locked && (
            <div className="flex justify-end pt-4 mt-4 border-t border-cream-200">
              <button onClick={() => submit('2')} className="bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 text-sm rounded-lg font-medium">
                Odeslat SWOT a plán →
              </button>
            </div>
          )}
        </TaskBlock>

        {task1Locked && task2Locked && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 text-center mt-4">
            <div className="text-2xl mb-2">✓</div>
            <div className="font-medium text-emerald-800">Děkujeme za odpovědi</div>
            <div className="text-sm text-emerald-700 mt-1">Předali jsme je vedení.</div>
          </div>
        )}
      </div>
    </PublicShell>
  );
}

function SaveIndicator({ saving, savedAt }) {
  if (saving) return <span className="text-xs text-ink-500">Ukládám…</span>;
  if (!savedAt) return null;
  return <span className="text-xs text-emerald-700">✓ Uloženo</span>;
}

function TaskBlock({ title, subtitle, deadline, locked, lockLabel, children }) {
  const cd = useCountdown(deadline);
  const chipCls = locked
    ? 'bg-cream-100 text-ink-500'
    : cd.tone === 'red' ? 'bg-red-50 text-red-700'
    : 'bg-amber-50 text-amber-700';
  return (
    <div className="bg-white border border-cream-200 rounded-xl p-5 md:p-6 mb-5">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <h3 className="text-base font-semibold text-ink-800 m-0">{title}</h3>
        <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${chipCls}`}>
          🕐 {locked ? lockLabel : `${fmtDateTime(deadline)} · ${cd.label}`}
        </span>
      </div>
      <p className="text-sm text-ink-600 mb-4">{subtitle}</p>
      {children}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div className="mb-3">
      <label className="text-xs font-medium text-ink-700 block mb-1">{label}</label>
      {children}
    </div>
  );
}

function Textarea({ value, onChange, placeholder, rows = 4, disabled }) {
  return (
    <textarea
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      disabled={disabled}
      className="w-full border border-ink-300 rounded-lg px-3 py-2.5 text-sm leading-relaxed disabled:bg-cream-50 disabled:text-ink-500 focus:border-brand-400 focus:ring-2 focus:ring-brand-100 outline-none"
    />
  );
}

function SwotItem({ letter, name, color, hint, value, onChange, placeholder, disabled }) {
  const tone = {
    emerald: 'border-l-emerald-500 text-emerald-600',
    coral:   'border-l-amber-600 text-amber-700',
    blue:    'border-l-blue-500 text-blue-600',
    red:     'border-l-red-500 text-red-600',
  }[color] || '';
  return (
    <div className="mb-4">
      <div className={`pl-4 border-l-[3px] mb-1 ${tone}`}>
        <div className="flex items-baseline gap-3">
          <span className={`text-2xl font-medium ${tone.split(' ')[1]}`}>{letter}</span>
          <span className="text-sm font-medium text-ink-800">{name}</span>
        </div>
        <p className="text-xs text-ink-600 mt-0.5 mb-2">{hint}</p>
      </div>
      <Textarea
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        rows={6}
        disabled={disabled}
      />
    </div>
  );
}

function ActionPlan({ plan, onChange, disabled }) {
  const updateRow = (i, patch) => {
    const next = plan.slice();
    next[i] = { ...next[i], ...patch };
    onChange(next);
  };
  const removeRow = (i) => {
    onChange(plan.filter((_, idx) => idx !== i));
  };
  const addRow = () => onChange([...plan, { what: '', due: '' }]);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[20px_1fr_150px_30px] gap-2 text-[11px] uppercase tracking-wide text-ink-500">
        <span></span><span>Co uděláš</span><span>Termín</span><span></span>
      </div>
      {plan.length === 0 && (
        <div className="text-xs text-ink-400 italic p-3 bg-cream-50 rounded">Zatím žádný krok. Klikni <strong>+ Přidat</strong> níže.</div>
      )}
      {plan.map((row, i) => (
        <div key={i} className="grid grid-cols-[20px_1fr_150px_30px] gap-2 items-start">
          <div className="text-xs text-ink-500 pt-2 text-right">{i + 1}.</div>
          <textarea
            value={row.what || ''}
            onChange={e => updateRow(i, { what: e.target.value })}
            rows={2}
            disabled={disabled}
            placeholder={`Např. „Najmout seniora na roli Z — zveřejnit inzerát, tři pohovory, vybrat a onboardnout."`}
            className="border border-ink-300 rounded px-2.5 py-2 text-sm disabled:bg-cream-50"
          />
          <input
            type="date"
            value={row.due || ''}
            onChange={e => updateRow(i, { due: e.target.value })}
            disabled={disabled}
            className="border border-ink-300 rounded px-2.5 py-2 text-sm disabled:bg-cream-50"
          />
          {!disabled && (
            <button
              type="button"
              onClick={() => removeRow(i)}
              title="Odebrat"
              className="text-ink-400 hover:text-red-600 text-lg leading-none"
            >×</button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={addRow}
          className="w-full mt-2 border border-dashed border-ink-300 hover:border-brand-400 hover:text-brand-600 rounded-lg py-2 text-sm text-ink-600 flex items-center justify-center gap-2"
        >
          + Přidat další krok
        </button>
      )}
    </div>
  );
}
