// Admin — detail školicí kampaně.
// Veřejný odkaz ke zkopírování, dvě deadliny s odpočtem, seznam účastníků,
// rozeslání pozvánek (interní uživatelé + externí emaily).

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';
import { trainings as api, users as usersApi } from '../api.js';

const fmtDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.toLocaleDateString('cs-CZ')} ${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')}`;
};

// Live odpočet, aktualizuje se 1× za minutu.
function useCountdown(deadline) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  if (!deadline) return { expired: false, label: '—' };
  const ms = new Date(deadline).getTime() - now;
  if (ms <= 0) return { expired: true, label: 'termín uplynul' };
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (d > 0) return { expired: false, label: `zbývá ${d} d ${h} h` };
  if (h > 0) return { expired: false, label: `zbývá ${h} h ${m} min` };
  return { expired: false, label: `zbývá ${m} min` };
}

export default function TrainingDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);

  const load = () => api.get(id).then(setData).finally(() => setLoading(false));
  useEffect(() => { load(); }, [id]);

  if (loading) return <div className="p-6">Načítám…</div>;
  if (!data) return <div className="p-6">Kampaň nenalezena.</div>;

  const { training, participants } = data;
  const publicUrl = `${window.location.origin}/skoleni/${training.slug}`;

  const copyUrl = () => {
    navigator.clipboard.writeText(publicUrl).then(() => {
      // nic — vizuální feedback řeší browser default
    });
  };

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <Link to="/skoleni-admin" className="text-xs text-brand-500 hover:underline">← Zpět na seznam</Link>
      <PageHeader title={training.title} subtitle="Veřejný odkaz lze poslat účastníkům." />

      <div className="bg-white border border-cream-200 rounded-xl p-4 mb-4">
        <div className="text-xs text-ink-500 mb-2">Veřejný odkaz (pošli lidem)</div>
        <div className="flex items-center gap-2 bg-cream-50 border border-dashed border-ink-300 rounded px-3 py-2">
          <code className="flex-1 text-xs break-all">{publicUrl}</code>
          <button onClick={copyUrl} className="text-xs bg-white border border-ink-300 rounded px-2 py-1 hover:bg-cream-50">
            Kopírovat
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
        <DeadlineCard label="Deadline — sebehodnocení" iso={training.task1_deadline} />
        <DeadlineCard label="Deadline — SWOT" iso={training.task2_deadline} />
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <button onClick={() => setShowInvite(true)} className="text-sm bg-brand-500 hover:bg-brand-600 text-white px-3 py-1.5 rounded font-medium">
          📧 Rozeslat pozvánku
        </button>
        <button
          onClick={() => {
            if (!confirm('Opravdu uzavřít kampaň? Noví účastníci se už nezaregistrují.')) return;
            api.update(id, { status: training.status === 'active' ? 'closed' : 'active' }).then(load);
          }}
          className="text-sm bg-white border border-ink-300 hover:bg-cream-50 text-ink-700 px-3 py-1.5 rounded"
        >
          {training.status === 'active' ? '🔒 Uzavřít kampaň' : '🔓 Znovu otevřít'}
        </button>
      </div>

      <h3 className="text-sm font-semibold text-ink-700 mb-2">
        Účastníci ({participants.filter(p => p.task1_submitted_at && p.task2_submitted_at).length} / {participants.length} dokončili)
      </h3>

      {participants.length === 0 ? (
        <div className="bg-white border border-cream-200 rounded-xl p-6 text-center text-ink-500 text-sm">
          Zatím nikdo nezačal. Rozešli pozvánku nebo zveřejni odkaz.
        </div>
      ) : (
        <div className="bg-white border border-cream-200 rounded-xl overflow-hidden">
          <div className="grid grid-cols-[2fr_1fr_1fr_1fr_40px] gap-2 px-4 py-2 text-[11px] uppercase tracking-wide text-ink-500 border-b border-cream-200 bg-cream-50">
            <div>Email</div>
            <div>Sebehodnocení</div>
            <div>SWOT</div>
            <div>Stav</div>
            <div></div>
          </div>
          {participants.map(p => (
            <Link
              key={p.id}
              to={`/skoleni-admin/${id}/ucastnik/${p.id}`}
              className="grid grid-cols-[2fr_1fr_1fr_1fr_40px] gap-2 px-4 py-2.5 text-sm border-b border-cream-100 hover:bg-cream-50"
            >
              <div className="text-ink-800 truncate">{p.email}</div>
              <div><TaskStatus done={p.task1_submitted_at} started={p.task1_started} /></div>
              <div><TaskStatus done={p.task2_submitted_at} started={p.task2_started} /></div>
              <div>
                {p.task1_submitted_at && p.task2_submitted_at
                  ? <span className="text-[11px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full">dokončeno</span>
                  : <span className="text-[11px] bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full">aktivní</span>}
              </div>
              <div className="text-ink-400">›</div>
            </Link>
          ))}
        </div>
      )}

      {showInvite && (
        <InviteModal
          trainingId={id}
          onClose={() => setShowInvite(false)}
          onSent={(result) => { setShowInvite(false); load(); alert(`Odesláno ${result.invited.length}, přeskočeno ${result.skipped.length}.`); }}
        />
      )}
    </div>
  );
}

function DeadlineCard({ label, iso }) {
  const { expired, label: cdLabel } = useCountdown(iso);
  return (
    <div className="bg-white border border-cream-200 rounded-xl p-4">
      <div className="text-xs text-ink-500">{label}</div>
      <div className="text-base font-medium text-ink-800 mt-1">{fmtDateTime(iso)}</div>
      <div className={`text-xs mt-0.5 ${expired ? 'text-ink-400' : 'text-amber-700'}`}>{cdLabel}</div>
    </div>
  );
}

function TaskStatus({ done, started }) {
  if (done) return <span className="text-[11px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded">✓ odesláno</span>;
  if (started) return <span className="text-[11px] bg-amber-50 text-amber-700 px-2 py-0.5 rounded">rozpracováno</span>;
  return <span className="text-[11px] bg-cream-100 text-ink-500 px-2 py-0.5 rounded">nezačal</span>;
}

function InviteModal({ trainingId, onClose, onSent }) {
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [extraEmails, setExtraEmails] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    usersApi.listAll().then(d => setUsers(d.users || [])).catch(() => setUsers([]));
  }, []);

  const toggle = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const submit = async () => {
    setSending(true);
    try {
      const emails = extraEmails.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
      const result = await api.invite(trainingId, {
        userIds: Array.from(selected),
        emails,
      });
      onSent(result);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Rozeslat pozvánku">
      <div className="space-y-4">
        <div>
          <div className="text-xs font-medium text-ink-600 mb-1">Interní uživatelé</div>
          <div className="max-h-60 overflow-y-auto border border-cream-200 rounded">
            {users.length === 0 && <div className="p-3 text-xs text-ink-500">Žádní uživatelé.</div>}
            {users.map(u => (
              <label key={u.id} className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-cream-50 cursor-pointer border-b border-cream-100 last:border-b-0">
                <input type="checkbox" checked={selected.has(u.id)} onChange={() => toggle(u.id)} />
                <span className="flex-1">{u.name}</span>
                <span className="text-xs text-ink-500">{u.email}</span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-ink-600 mb-1">Externí emaily (jen z domény @vitom.cz)</div>
          <textarea
            value={extraEmails}
            onChange={e => setExtraEmails(e.target.value)}
            rows={3}
            placeholder="jmeno1@vitom.cz, jmeno2@vitom.cz"
            className="w-full border border-ink-300 rounded px-3 py-2 text-sm font-mono"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 text-sm border border-ink-300 rounded">
            Zrušit
          </button>
          <button
            onClick={submit}
            disabled={sending || (selected.size === 0 && extraEmails.trim() === '')}
            className="bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white px-4 py-2 text-sm rounded font-medium"
          >
            {sending ? 'Odesílám…' : 'Odeslat pozvánky'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
