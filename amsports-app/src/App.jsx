import { useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase';
import Admin from './Admin.jsx';

const eur = (c) => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const when = (d) =>
  new Date(d).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = (d) => new Date(d).toLocaleDateString('fr-FR');

const MSG = {
  insufficient_credits: "Tu n'as pas assez de crédits pour cette activité.",
  already_registered: 'Tu es déjà inscrit à cette séance.',
  session_full: 'Cette séance est complète.',
  session_unavailable: "Cette séance n'est plus disponible.",
  no_member: "Ta fiche adhérent n'existe pas encore : confirme ton email puis reconnecte-toi.",
  helloasso_unavailable: 'Le paiement HelloAsso est indisponible, réessaie dans un instant.',
  free_session_use_credits_or_admin: "Séance gratuite : contacte l'organisation pour t'inscrire.",
};
// Traduit une erreur (rpc ou Edge Function) en message lisible
async function explain(e) {
  let t = e?.message || '';
  try { t += ' ' + JSON.stringify(await e.context.json()); } catch { /* pas de corps JSON */ }
  const k = Object.keys(MSG).find((k) => t.includes(k));
  return MSG[k] || 'Une erreur est survenue, réessaie.';
}

/* ---------------- Connexion / inscription ---------------- */
function Auth() {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ email: '', password: '', first_name: '', last_name: '' });
  const [msg, setMsg] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setMsg('');
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email: f.email, password: f.password });
      if (error) setMsg('Email ou mot de passe incorrect.');
    } else {
      const { error } = await supabase.auth.signUp({
        email: f.email, password: f.password,
        options: { data: { first_name: f.first_name, last_name: f.last_name } },
      });
      setMsg(error ? error.message : 'Compte créé ! Confirme ton email (vérifie tes spams) puis connecte-toi.');
    }
  }

  return (
    <div className="wrap">
      <header className="top"><h1>Am'Sports</h1></header>
      <form className="card" onSubmit={submit}>
        <h3>{mode === 'login' ? 'Connexion' : 'Créer mon compte'}</h3>
        {mode === 'signup' && (<>
          <input placeholder="Prénom" value={f.first_name} onChange={set('first_name')} required />
          <input placeholder="Nom" value={f.last_name} onChange={set('last_name')} required />
        </>)}
        <input type="email" placeholder="Email" value={f.email} onChange={set('email')} required />
        <input type="password" placeholder="Mot de passe (8 caractères min.)" minLength={8} value={f.password} onChange={set('password')} required />
        <button type="submit">{mode === 'login' ? 'Se connecter' : "S'inscrire"}</button>
        {msg && <p className="muted">{msg}</p>}
        <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? 'Pas de compte ? Créer le mien' : 'Déjà un compte ? Me connecter'}
        </button>
      </form>
    </div>
  );
}

/* ---------------- Retour de paiement HelloAsso ---------------- */
function PaymentResult() {
  const pid = new URLSearchParams(window.location.search).get('pid');
  const [status, setStatus] = useState('pending');

  useEffect(() => {
    let tries = 0, stop = false;
    async function check() {
      // Le serveur relit l'état réel chez HelloAsso : on ne croit pas l'URL de retour
      const { data } = await supabase.functions.invoke('verify-checkout', { body: { payment_id: pid } });
      if (stop) return;
      const s = data?.status || 'pending';
      setStatus(s);
      if (s === 'pending' && ++tries < 8) setTimeout(check, 3000);
    }
    if (pid) check();
    return () => { stop = true; };
  }, [pid]);

  const text = {
    pending: 'Vérification de ton paiement en cours…',
    paid: '✅ Paiement confirmé ! Ton inscription / ton carnet est à jour.',
    failed: '❌ Le paiement a été refusé ou a échoué. Tu n\'as pas été débité.',
    abandoned: 'Paiement abandonné. Tu peux réessayer depuis les activités.',
    refunded: 'Ce paiement a été remboursé.',
  }[status] || 'Statut inconnu.';

  return (
    <div className="wrap">
      <header className="top"><h1>Am'Sports</h1></header>
      <div className="card">
        <h3>Résultat du paiement</h3>
        <p>{text}</p>
        {status === 'pending' && <p className="muted">Si ça dure, ferme cette page : la confirmation arrivera dès que HelloAsso nous la transmet.</p>}
        <div className="row"><button onClick={() => (window.location.href = '/')}>Retour à l'application</button></div>
      </div>
    </div>
  );
}

/* ---------------- Espace adhérent ---------------- */
function Home({ isAdmin, openAdmin }) {
  const [tab, setTab] = useState('activities');
  const [d, setD] = useState({ sessions: [], regs: [], balances: [], packs: [], ledger: [], payments: [], history: [], activities: [] });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  const say = (m) => { setToast(m); setTimeout(() => setToast(''), 4000); };

  const load = useCallback(async () => {
    const q = supabase;
    const [s, r, b, p, l, pay, h, a] = await Promise.all([
      q.from('sessions').select('id,starts_at,location,activities(id,name,description,price_cents,location)')
        .eq('status', 'scheduled').gte('starts_at', new Date().toISOString()).order('starts_at').limit(40),
      q.from('registrations').select('id,session_id,status,payment_method').neq('status', 'cancelled'),
      q.from('member_balances').select('activity_id,balance'),
      q.from('packs').select('*').eq('active', true).order('price_cents'),
      q.from('credit_ledger').select('id,delta,reason,note,created_at').order('created_at', { ascending: false }).limit(50),
      q.from('payments').select('id,kind,amount_cents,status,created_at,activities(name),packs(name)').order('created_at', { ascending: false }).limit(50),
      q.from('registrations').select('id,status,payment_method,created_at,sessions(starts_at,activities(name))').order('created_at', { ascending: false }).limit(50),
      q.from('activities').select('id,name'),
    ]);
    setD({ sessions: s.data || [], regs: r.data || [], balances: b.data || [], packs: p.data || [], ledger: l.data || [], payments: pay.data || [], history: h.data || [], activities: a.data || [] });
  }, []);
  useEffect(() => { load(); }, [load]);

  const regBySession = Object.fromEntries(d.regs.map((r) => [r.session_id, r]));
  // crédits utilisables pour une activité = crédits dédiés + crédits multi-activités
  const creditsFor = (actId) => d.balances.filter((b) => b.activity_id === null || b.activity_id === actId).reduce((n, b) => n + b.balance, 0);
  const actName = (id) => d.activities.find((a) => a.id === id)?.name || 'Multi-activités';

  async function run(fn, okMsg) {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) say(await explain(error)); else { say(okMsg); load(); }
  }
  async function checkout(body) {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('create-checkout', { body });
    if (error || !data?.redirectUrl) { setBusy(false); say(await explain(error || { message: '' })); return; }
    window.location.href = data.redirectUrl; // paiement sécurisé HelloAsso
  }

  return (
    <div className="wrap">
      {toast && <div className="toast">{toast}</div>}
      <header className="top">
        <h1>Am'Sports</h1>
        <div>
          {isAdmin && <button className="link" onClick={openAdmin}>⚙️ Admin</button>}
          <button className="link" onClick={() => supabase.auth.signOut()}>Déconnexion</button>
        </div>
      </header>

      {tab === 'activities' && (d.sessions.length === 0
        ? <p className="muted">Aucune séance à venir pour le moment.</p>
        : d.sessions.map((s) => {
          const a = s.activities, reg = regBySession[s.id], cr = creditsFor(a.id);
          return (
            <div className="card" key={s.id}>
              <h3>{a.name}</h3>
              <div className="muted">{when(s.starts_at)} · {s.location || a.location || 'Lieu à préciser'}</div>
              {a.description && <p className="muted">{a.description}</p>}
              {reg ? (
                <div className="row">
                  <span className="badge confirmed">Inscrit ✓</span>
                  <button className="ghost" disabled={busy}
                    onClick={() => run(() => supabase.rpc('cancel_registration', { p_registration: reg.id }), 'Inscription annulée (crédit remboursé si éligible : séance dans +24 h).')}>
                    Annuler
                  </button>
                </div>
              ) : (
                <div className="row">
                  {a.price_cents > 0 && <button disabled={busy} onClick={() => checkout({ kind: 'session', session_id: s.id })}>Payer {eur(a.price_cents)}</button>}
                  {cr > 0 && <button className="ghost" disabled={busy}
                    onClick={() => run(() => supabase.rpc('register_with_credits', { p_session: s.id }), 'Inscrit avec 1 crédit ✓')}>
                    Utiliser 1 crédit ({cr})
                  </button>}
                </div>
              )}
            </div>
          );
        }))}

      {tab === 'wallet' && (<>
        <div className="card">
          <div className="muted">Mon solde de crédits</div>
          <div className="big">{d.balances.reduce((n, b) => n + b.balance, 0)}</div>
          {d.balances.filter((b) => b.balance !== 0).map((b) => (
            <div className="muted" key={b.activity_id || 'all'}>{actName(b.activity_id)} : {b.balance}</div>
          ))}
        </div>
        <h3>Acheter un carnet</h3>
        {d.packs.map((k) => (
          <div className="card" key={k.id}>
            <h3>{k.name}</h3>
            <div className="muted">{k.credits} séances · {k.activity_id ? actName(k.activity_id) : 'toutes activités'}{k.validity_days ? ` · valable ${k.validity_days} j` : ''}</div>
            <div className="row"><button disabled={busy} onClick={() => checkout({ kind: 'pack', pack_id: k.id })}>Acheter {eur(k.price_cents)}</button></div>
          </div>
        ))}
        <h3>Mouvements</h3>
        {d.ledger.map((m) => (
          <div className="card" key={m.id}>
            <span className={m.delta > 0 ? 'pos' : 'neg'}>{m.delta > 0 ? '+' : ''}{m.delta}</span>{' '}
            <span className="muted">{{ pack_purchase: 'Achat de carnet', debit: 'Inscription', refund: 'Crédit remboursé', admin_adjust: 'Ajustement', expiry: 'Expiration', payment_refund: 'Remboursement carnet' }[m.reason]} · {day(m.created_at)}{m.note ? ` · ${m.note}` : ''}</span>
          </div>
        ))}
      </>)}

      {tab === 'history' && (<>
        <h3>Mes paiements</h3>
        {d.payments.length === 0 && <p className="muted">Aucun paiement.</p>}
        {d.payments.map((p) => (
          <div className="card" key={p.id}>
            <b>{eur(p.amount_cents)}</b> · {p.kind === 'pack' ? p.packs?.name : p.activities?.name}{' '}
            <span className={`badge ${p.status}`}>{{ pending: 'en attente', paid: 'payé', failed: 'refusé', abandoned: 'abandonné', refunded: 'remboursé' }[p.status]}</span>
            <div className="muted">{day(p.created_at)}</div>
          </div>
        ))}
        <h3>Mes inscriptions</h3>
        {d.history.map((h) => (
          <div className="card" key={h.id}>
            {h.sessions?.activities?.name} <span className={`badge ${h.status}`}>{h.status === 'confirmed' ? 'confirmée' : 'annulée'}</span>
            <div className="muted">{h.sessions && when(h.sessions.starts_at)} · {h.payment_method === 'credits' ? 'crédit' : h.payment_method === 'helloasso' ? 'HelloAsso' : 'manuel'}</div>
          </div>
        ))}
      </>)}

      <nav className="tabs">
        {[['activities', '🏸 Activités'], ['wallet', '🎟️ Carnets'], ['history', '🧾 Historique']].map(([k, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); load(); }}>{label}</button>
        ))}
      </nav>
    </div>
  );
}

/* ---------------- Racine ---------------- */
export default function App() {
  const [session, setSession] = useState(undefined);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminView, setAdminView] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Le rôle sert uniquement à afficher le bouton : la vraie protection est la RLS côté base
  useEffect(() => {
    setIsAdmin(false); setAdminView(false);
    if (session) supabase.from('profiles').select('role').eq('id', session.user.id).single().then(({ data }) => setIsAdmin(data?.role === 'admin'));
  }, [session]);

  if (session === undefined) return null;
  if (!session) return <Auth />;
  if (window.location.pathname.startsWith('/payment/result')) return <PaymentResult />;
  if (adminView && isAdmin) return <Admin onExit={() => setAdminView(false)} />;
  return <Home isAdmin={isAdmin} openAdmin={() => setAdminView(true)} />;
}
