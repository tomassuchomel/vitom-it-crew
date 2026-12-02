// Admin — seznam školicích kampaní s možností založit novou.
// Detail kampaně je na vlastní stránce /skoleni-admin/:id.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import Modal from '../components/Modal.jsx';
import { trainings as api } from '../api.js';

const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString('cs-CZ') : '—';
const fmtDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.toLocaleDateString('cs-CZ')} ${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')}`;
};
// Minimální formát pro <input type="datetime-local"> — bez sekund, lokální čas.
const toLocalInput = (d) => {
  const pad = n => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function Trainings() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const load = () => api.list().then(d => setItems(d.trainings || [])).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <PageHeader
        title="Školení"
        subtitle="Krátkodobé kampaně pro zpětnou vazbu a osobní úkoly po tréninku."
      />
      <div className="flex justify-end mb-4">
        <button
          onClick={() => setShowCreate(true)}
          className="bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 rounded font-medium text-sm"
        >
          + Nové školení
        </button>
      </div>
      {loading ? (
        <div className="text-ink-400">Načítám…</div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-cream-200 rounded-xl p-8 text-center text-ink-500">
          Zatím žádná kampaň. Založ první přes <strong>+ Nové školení</strong>.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map(t => (
            <Link
              key={t.id}
              to={`/skoleni-admin/${t.id}`}
              className="block bg-white border border-cream-200 rounded-xl p-4 hover:border-brand-300 transition"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="font-medium text-ink-800">{t.title}</div>
                  <div className="text-xs text-ink-500 mt-0.5">
                    Vytvořeno {fmtDate(t.created_at)} · slug <code className="bg-cream-50 px-1 rounded">{t.slug}</code>
                  </div>
                  <div className="text-[11px] text-ink-500 mt-1 space-x-3">
                    <span>Sebehodnocení: <strong className="text-ink-800">{fmtDateTime(t.task1_deadline)}</strong></span>
                    <span>SWOT: <strong className="text-ink-800">{fmtDateTime(t.task2_deadline)}</strong></span>
                  </div>
                </div>
                <div className="text-right">
                  <span className={`inline-block text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                    t.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-100 text-ink-500'
                  }`}>
                    {t.status === 'active' ? 'aktivní' : 'uzavřeno'}
                  </span>
                  <div className="text-xs text-ink-500 mt-2">
                    {t.completed_count} / {t.participants_count} dokončili
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
      {showCreate && (
        <CreateModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); load(); }}
        />
      )}
    </div>
  );
}

function CreateModal({ onClose, onCreated }) {
  // Defaulty: pátek 12:00 tohoto týdne, středa 10:00 příští týden.
  const defaultD1 = (() => {
    const d = new Date();
    const dow = d.getDay();
    const daysToFri = (5 - dow + 7) % 7 || 7;
    d.setDate(d.getDate() + daysToFri);
    d.setHours(12, 0, 0, 0);
    return toLocalInput(d);
  })();
  const defaultD2 = (() => {
    const d = new Date();
    const dow = d.getDay();
    const daysToWed = ((3 - dow + 7) % 7 || 7) + 7;
    d.setDate(d.getDate() + daysToWed);
    d.setHours(10, 0, 0, 0);
    return toLocalInput(d);
  })();

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [d1, setD1] = useState(defaultD1);
  const [d2, setD2] = useState(defaultD2);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const autoSlug = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

  const submit = async (e) => {
    e.preventDefault();
    setErrors({});
    setSaving(true);
    try {
      await api.create({
        slug: slug || autoSlug(title),
        title,
        task1_deadline: new Date(d1).toISOString(),
        task2_deadline: new Date(d2).toISOString(),
      });
      onCreated();
    } catch (err) {
      setErrors(err.response?.data?.fields || { _: err.response?.data?.message || err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Nové školení">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="text-xs font-medium text-ink-600">Název</label>
          <input
            type="text" required
            value={title}
            onChange={e => { setTitle(e.target.value); if (!slug) setSlug(autoSlug(e.target.value)); }}
            className="w-full border border-ink-300 rounded px-3 py-2 text-sm"
            placeholder="Manažerský workshop — prosinec 2026"
          />
          {errors.title && <div className="text-xs text-red-600 mt-1">{errors.title}</div>}
        </div>
        <div>
          <label className="text-xs font-medium text-ink-600">Slug (URL identifikátor)</label>
          <input
            type="text" required
            value={slug}
            onChange={e => setSlug(e.target.value)}
            className="w-full border border-ink-300 rounded px-3 py-2 text-sm font-mono"
            placeholder="manazersky-workshop-2026"
            pattern="[a-z0-9\-]{3,80}"
          />
          <div className="text-[11px] text-ink-500 mt-1">
            Veřejná URL bude: <code>/skoleni/{slug || 'slug'}</code>
          </div>
          {errors.slug && <div className="text-xs text-red-600 mt-1">{errors.slug}</div>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-ink-600">Deadline — sebehodnocení</label>
            <input
              type="datetime-local" required
              value={d1}
              onChange={e => setD1(e.target.value)}
              className="w-full border border-ink-300 rounded px-3 py-2 text-sm"
            />
            {errors.task1_deadline && <div className="text-xs text-red-600 mt-1">{errors.task1_deadline}</div>}
          </div>
          <div>
            <label className="text-xs font-medium text-ink-600">Deadline — SWOT</label>
            <input
              type="datetime-local" required
              value={d2}
              onChange={e => setD2(e.target.value)}
              className="w-full border border-ink-300 rounded px-3 py-2 text-sm"
            />
            {errors.task2_deadline && <div className="text-xs text-red-600 mt-1">{errors.task2_deadline}</div>}
          </div>
        </div>
        {errors._ && <div className="text-xs text-red-600">{errors._}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 text-sm border border-ink-300 rounded">
            Zrušit
          </button>
          <button type="submit" disabled={saving} className="bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white px-4 py-2 text-sm rounded font-medium">
            {saving ? 'Ukládám…' : 'Vytvořit'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
