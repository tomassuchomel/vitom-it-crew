// Veřejná landing page školicí kampaně.
// URL: /skoleni/:slug
// Účastník zadá svůj @vitom.cz email → BE vytvoří záznam + pošle osobní odkaz.

import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { trainings as api } from '../../api.js';

export default function TrainingLanding() {
  const { slug } = useParams();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setSending(true);
    try {
      await api.start(slug, email.trim().toLowerCase());
      setSent(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Něco se nepovedlo. Zkus to znovu.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-cream-50 to-cream-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl border border-cream-200 p-7 shadow-sm">
        <div className="text-[11px] tracking-widest uppercase text-brand-500 font-semibold mb-2">
          VITOM Školení
        </div>
        {sent ? (
          <>
            <h1 className="text-2xl font-medium text-ink-800 mb-2">Odkaz je na cestě 📬</h1>
            <p className="text-sm text-ink-600 leading-relaxed">
              Pokud je tvůj email zapsaný v naší doméně, pošleme ti osobní odkaz k vyplnění
              formuláře. Zkontroluj si schránku (včetně spamu).
            </p>
            <button
              onClick={() => { setSent(false); setEmail(''); }}
              className="text-sm text-brand-500 hover:underline mt-4"
            >
              Zadat jiný email
            </button>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-medium text-ink-800 mb-2">Vítej po školení</h1>
            <p className="text-sm text-ink-600 leading-relaxed mb-5">
              Formulář má dva termíny — sebehodnocení a SWOT analýzu. Můžeš se kdykoli vrátit,
              odpovědi se ukládají průběžně. Email slouží k identifikaci — pošleme ti tvůj
              osobní odkaz na schránku.
            </p>
            <form onSubmit={submit} className="space-y-4">
              <div>
                <label className="text-xs font-medium text-ink-700">Tvůj pracovní email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="jmeno@vitom.cz"
                  className="w-full mt-1 border border-ink-300 rounded-lg px-3 py-2.5 text-sm focus:border-brand-400 focus:ring-2 focus:ring-brand-100 outline-none"
                />
                <p className="text-[11px] text-ink-500 mt-1">
                  Jen domény @vitom.cz. Osobní odkaz chraň — nikomu ho neposílej dál.
                </p>
              </div>
              {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1.5">{error}</div>}
              <button
                type="submit"
                disabled={sending}
                className="w-full bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm"
              >
                {sending ? 'Odesílám…' : 'Vygenerovat můj odkaz →'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
