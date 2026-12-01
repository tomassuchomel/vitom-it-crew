// Admin — detail odpovědí jednoho účastníka.
// AI vyhodnocení zatím placeholder — user řekl, že se bude ptát přímo v chatu.

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader.jsx';
import { trainings as api } from '../api.js';

const fmtDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.toLocaleDateString('cs-CZ')} ${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')}`;
};

export default function TrainingParticipant() {
  const { id, pid } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.participant(id, pid).then(setData).finally(() => setLoading(false));
  }, [id, pid]);

  if (loading) return <div className="p-6">Načítám…</div>;
  if (!data) return <div className="p-6">Nenalezeno.</div>;

  const { participant, training } = data;
  const a = participant.answers || {};
  const self = a.self || {};
  const swot = a.swot || {};
  const plan = Array.isArray(a.plan) ? a.plan : [];

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <Link to={`/skoleni-admin/${id}`} className="text-xs text-brand-500 hover:underline">← Zpět na kampaň</Link>
      <PageHeader title={participant.email} subtitle={`${training.title}`} />

      <div className="grid grid-cols-2 gap-3 mb-6">
        <StatusBlock
          label="Sebehodnocení"
          submittedAt={participant.task1_submitted_at}
          deadline={training.task1_deadline}
        />
        <StatusBlock
          label="SWOT + akční plán"
          submittedAt={participant.task2_submitted_at}
          deadline={training.task2_deadline}
        />
      </div>

      {/* AI vyhodnocení — pro teď jen placeholder. Reálné vyhodnocení si user
          objedná v chatu (podle vlastního promptu). */}
      <div className="bg-brand-50 border border-brand-200 rounded-xl p-4 mb-6">
        <div className="text-xs font-semibold text-brand-700 mb-1">✨ AI vyhodnocení</div>
        <p className="text-sm text-ink-700 m-0">
          Zkopíruj odpovědi níže a popros Clauda v chatu, ať je vyhodnotí podle tvé šablony.
          (Automatické vyhodnocení si dodáme, až budeš mít jasno, co přesně má říkat.)
        </p>
      </div>

      <Section title="Otázka — co ti dalo školení?">
        <AnswerText text={a.intro} />
      </Section>

      <Section title="Úkol 1 · Sebehodnocení jako manažer">
        <AnswerField label="Jak sebe vnímáš jako manažera?" text={self.role} />
        <AnswerField label="Silné stránky" text={self.strengths} />
        <AnswerField label="Slabé stránky" text={self.weaknesses} />
        <AnswerField label="Největší příležitost pro růst" text={self.opportunity} />
        <AnswerField label="Jak už dnes pracuješ na rozvoji?" text={self.workingOn} />
      </Section>

      <Section title="Úkol 2 · SWOT analýza oddělení">
        <AnswerField label="S · Silné stránky" text={swot.s} />
        <AnswerField label="W · Slabé stránky" text={swot.w} />
        <AnswerField label="O · Příležitosti" text={swot.o} />
        <AnswerField label="T · Hrozby" text={swot.t} />
      </Section>

      <Section title="Akční plán">
        {plan.length === 0 ? (
          <div className="text-ink-400 italic text-sm">Žádné kroky.</div>
        ) : (
          <ol className="space-y-2 list-decimal list-inside">
            {plan.map((step, i) => (
              <li key={i} className="text-sm">
                <span className="text-ink-800 whitespace-pre-wrap">{step.what || '—'}</span>
                {step.due && <span className="text-xs text-ink-500 ml-2">(do {step.due})</span>}
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}

function StatusBlock({ label, submittedAt, deadline }) {
  return (
    <div className="bg-white border border-cream-200 rounded-xl p-4">
      <div className="text-xs text-ink-500">{label}</div>
      {submittedAt ? (
        <div className="text-sm text-emerald-700 mt-1">✓ Odesláno {fmtDateTime(submittedAt)}</div>
      ) : (
        <div className="text-sm text-amber-700 mt-1">Nebylo odesláno</div>
      )}
      <div className="text-[11px] text-ink-500 mt-0.5">Deadline: {fmtDateTime(deadline)}</div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="bg-white border border-cream-200 rounded-xl p-5 mb-4">
      <h3 className="text-sm font-semibold text-ink-700 mb-3">{title}</h3>
      {children}
    </div>
  );
}

function AnswerField({ label, text }) {
  return (
    <div className="mb-3 last:mb-0">
      <div className="text-[11px] uppercase tracking-wide text-ink-500 mb-1">{label}</div>
      <AnswerText text={text} />
    </div>
  );
}

function AnswerText({ text }) {
  if (!text || !text.trim()) {
    return <div className="text-ink-400 italic text-sm">(nic nevyplněno)</div>;
  }
  return <div className="text-sm text-ink-800 whitespace-pre-wrap">{text}</div>;
}
