import { useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase';

const eur = (c) => ((c || 0) / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const dt = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const dow = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const fullName = (m) => [m?.first_name, m?.last_name].filter(Boolean).join(' ') || m?.email || '—';

function csv(name, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(esc).join(';')).join('\n')], { type: 'text/csv' }));
  a.download = name;
  a.click();
}
const adminFn = (action) => supabase.functions.invoke('admin-helloasso', { body: { action } });

function Bars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return rows.length === 0 ? <p className="muted">Aucune donnée.</p> : rows.map(([l, v]) => (
    <div key={l} className="barrow"><span className="muted">{l}</span>
      <div className="bar"><i style={{ width: `${(v / max) * 100}%` }} /></div><b>{eur(v)}</b></div>
  ));
}

/* ---------- Vue d'ensemble ---------- */
function Overview() {
  const [k, setK] = useState({});
  const [pays, setPays] = useState([]);
  const [acts, setActs] = useState([]);
  const [range, setRange] = useState(90);
  const [act, setAct] = useState('');

  useEffect(() => {
    (async () => {
      const c = (q) => q.then((r) => r.count ?? 0);
      const H = { count: 'exact', head: true };
      const [m, ma, r, pp, us, a] = await Promise.all([
        c(supabase.from('members').select('id', H)),
        c(supabase.from('members').select('id', H).eq('status', 'active')),
        c(supabase.from('registrations').select('id', H).eq('status', 'confirmed')),
        c(supabase.from('payments').select('id', H).eq('status', 'pending')),
        c(supabase.from('sessions').select('id', H).eq('status', 'scheduled').gte('starts_at', new Date().toISOString())),
        supabase.from('activities').select('id,name').order('name'),
      ]);
      setK({ m, ma, r, pp, us });
      setActs(a.data || []);
    })();
  }, []);
  useEffect(() => {
    (async () => {
      let q = supabase.from('payments').select('amount_cents,paid_at,activity_id,activities(name)').eq('status', 'paid').limit(3000);
      if (range) q = q.gte('paid_at', new Date(Date.now() - range * 864e5).toISOString());
      setPays((await q).data || []);
    })();
  }, [range]);

  const f = act ? pays.filter((p) => p.activity_id === act) : pays;
  const group = (key) => {
    const o = {};
    f.forEach((p) => { const x = key(p); o[x] = (o[x] || 0) + p.amount_cents; });
    return Object.entries(o);
  };
  return (<>
    <div className="row">
      <select value={range} onChange={(e) => setRange(+e.target.value)}>
        <option value={30}>30 jours</option><option value={90}>90 jours</option><option value={365}>12 mois</option><option value={0}>Tout</option>
      </select>
      <select value={act} onChange={(e) => setAct(e.target.value)}>
        <option value="">Toutes activités</option>{acts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </div>
    <div className="grid">
      {[['Adhérents', k.m], ['Actifs', k.ma], ['Inscriptions', k.r], ['Séances à venir', k.us], ['Paiements en attente', k.pp], ['Chiffre d\'affaires', eur(f.reduce((n, p) => n + p.amount_cents, 0))]]
        .map(([l, v]) => <div className="card stat" key={l}><div className="muted">{l}</div><div className="big">{v ?? '…'}</div></div>)}
    </div>
    <h3>Recettes par activité</h3>
    <div className="card"><Bars rows={group((p) => p.activities?.name || 'Carnets multi-activités')} /></div>
    <h3>Par mois</h3>
    <div className="card"><Bars rows={group((p) => (p.paid_at || '').slice(0, 7)).sort()} /></div>
  </>);
}

/* ---------- Adhérents ---------- */
function Members({ say }) {
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  const [nm, setNm] = useState({ email: '', first_name: '', last_name: '' });
  const load = useCallback(async () => {
    setList((await supabase.from('members').select('*').order('last_name', { nullsFirst: false }).limit(1000)).data || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (sel) return <MemberDetail m={sel} back={() => { setSel(null); load(); }} say={say} />;
  const shown = list.filter((m) => `${fullName(m)} ${m.email}`.toLowerCase().includes(q.toLowerCase()));
  return (<>
    <input placeholder="Rechercher un adhérent…" value={q} onChange={(e) => setQ(e.target.value)} />
    <details className="card"><summary>➕ Ajouter un adhérent (sans compte)</summary>
      <input placeholder="Email" value={nm.email} onChange={(e) => setNm({ ...nm, email: e.target.value })} />
      <input placeholder="Prénom" value={nm.first_name} onChange={(e) => setNm({ ...nm, first_name: e.target.value })} />
      <input placeholder="Nom" value={nm.last_name} onChange={(e) => setNm({ ...nm, last_name: e.target.value })} />
      <button onClick={async () => {
        const { error } = await supabase.from('members').insert({ ...nm, email: nm.email.trim().toLowerCase(), status: 'active' });
        say(error ? (error.code === '23505' ? 'Un adhérent existe déjà avec cet email.' : error.message) : 'Adhérent ajouté.');
        if (!error) { setNm({ email: '', first_name: '', last_name: '' }); load(); }
      }}>Ajouter</button>
    </details>
    <p className="muted">{shown.length} adhérent(s)</p>
    {shown.map((m) => (
      <div className="card click" key={m.id} onClick={() => setSel(m)}>
        <b>{fullName(m)}</b> <span className={`badge ${m.status === 'active' ? 'paid' : m.status === 'pending' ? '' : 'failed'}`}>{m.status}</span>
        <div className="muted">{m.email}{m.user_id ? ' · compte lié' : ' · sans compte'}</div>
      </div>
    ))}
    <div className="row"><button className="ghost" onClick={() => csv('adherents.csv', [['Nom', 'Email', 'Téléphone', 'Statut', 'Adhésion'], ...list.map((m) => [fullName(m), m.email, m.phone, m.status, m.joined_at])])}>Exporter CSV</button></div>
  </>);
}

function MemberDetail({ m, back, say }) {
  const [f, setF] = useState(m);
  const [d, setD] = useState({ bal: [], led: [], pay: [], reg: [], acts: [] });
  const [adj, setAdj] = useState({ delta: '', act: '', note: '' });
  const load = useCallback(async () => {
    const [bal, led, pay, reg, acts] = await Promise.all([
      supabase.from('member_balances').select('activity_id,balance').eq('member_id', m.id),
      supabase.from('credit_ledger').select('id,delta,reason,note,created_at').eq('member_id', m.id).order('created_at', { ascending: false }).limit(30),
      supabase.from('payments').select('id,amount_cents,status,kind,created_at,activities(name),packs(name)').eq('member_id', m.id).order('created_at', { ascending: false }),
      supabase.from('registrations').select('id,status,attended,sessions(starts_at,activities(name))').eq('member_id', m.id).order('created_at', { ascending: false }).limit(40),
      supabase.from('activities').select('id,name').order('name'),
    ]);
    setD({ bal: bal.data || [], led: led.data || [], pay: pay.data || [], reg: reg.data || [], acts: acts.data || [] });
  }, [m.id]);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const name = (id) => d.acts.find((a) => a.id === id)?.name || 'Multi-activités';

  return (<>
    <button className="link" onClick={back}>← Retour</button>
    <div className="card">
      <h3>{fullName(f)}</h3>
      <input placeholder="Prénom" value={f.first_name || ''} onChange={set('first_name')} />
      <input placeholder="Nom" value={f.last_name || ''} onChange={set('last_name')} />
      <input placeholder="Téléphone" value={f.phone || ''} onChange={set('phone')} />
      <select value={f.status} onChange={set('status')}>{['pending', 'active', 'expired', 'suspended'].map((s) => <option key={s}>{s}</option>)}</select>
      <div className="muted">{f.email} · adhésion le {f.joined_at}</div>
      <div className="row"><button onClick={async () => {
        const { error } = await supabase.from('members').update({ first_name: f.first_name, last_name: f.last_name, phone: f.phone, status: f.status }).eq('id', m.id);
        say(error ? error.message : 'Fiche enregistrée.');
      }}>Enregistrer</button></div>
    </div>
    <div className="card">
      <h3>Crédits : {d.bal.reduce((n, b) => n + b.balance, 0)}</h3>
      {d.bal.map((b) => <div className="muted" key={b.activity_id || 'all'}>{name(b.activity_id)} : {b.balance}</div>)}
      <div className="row">
        <input style={{ width: 90 }} type="number" placeholder="± crédits" value={adj.delta} onChange={(e) => setAdj({ ...adj, delta: e.target.value })} />
        <select value={adj.act} onChange={(e) => setAdj({ ...adj, act: e.target.value })}><option value="">Multi-activités</option>{d.acts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      </div>
      <input placeholder="Justification (obligatoire)" value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} />
      <button onClick={async () => {
        const { error } = await supabase.rpc('admin_adjust_credits', { p_member: m.id, p_delta: parseInt(adj.delta, 10), p_activity: adj.act || null, p_note: adj.note });
        say(error ? (error.message.includes('note_required') ? 'Justification obligatoire.' : error.message) : 'Crédits ajustés.');
        if (!error) { setAdj({ delta: '', act: '', note: '' }); load(); }
      }}>Ajuster</button>
      {d.led.map((l) => <div className="muted" key={l.id}><span className={l.delta > 0 ? 'pos' : 'neg'}>{l.delta > 0 ? '+' : ''}{l.delta}</span> {l.reason} · {dt(l.created_at)}{l.note ? ` · ${l.note}` : ''}</div>)}
    </div>
    <h3>Paiements</h3>
    {d.pay.map((p) => <div className="card" key={p.id}><b>{eur(p.amount_cents)}</b> {p.kind === 'pack' ? p.packs?.name : p.activities?.name} <span className={`badge ${p.status}`}>{p.status}</span><div className="muted">{dt(p.created_at)}</div></div>)}
    <h3>Participations</h3>
    {d.reg.map((r) => <div className="card" key={r.id}>{r.sessions?.activities?.name} · {dt(r.sessions?.starts_at)} <span className={`badge ${r.status}`}>{r.status}</span>{r.attended === true && ' ✅'}{r.attended === false && ' ❌'}</div>)}
  </>);
}

/* ---------- Activités, sessions, carnets ---------- */
const emptyAct = { name: '', description: '', price: '', capacity: '', location: '', frequency: 'once', weekday: 1, start_time: '20:00', end_time: '22:00', active: true };

function Activities({ say }) {
  const [acts, setActs] = useState([]);
  const [packs, setPacks] = useState([]);
  const [members, setMembers] = useState([]);
  const [form, setForm] = useState(null);
  const [cur, setCur] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [open, setOpen] = useState(null);
  const [pk, setPk] = useState({ name: '', credits: 10, price: '', activity_id: '', validity_days: '' });
  const [when, setWhen] = useState('');

  const load = useCallback(async () => {
    const [a, p, m] = await Promise.all([
      supabase.from('activities').select('*').order('name'),
      supabase.from('packs').select('*').order('price_cents'),
      supabase.from('members').select('id,first_name,last_name,email').order('last_name'),
    ]);
    setActs(a.data || []); setPacks(p.data || []); setMembers(m.data || []);
  }, []);
  const loadSessions = useCallback(async (id) => {
    const { data } = await supabase.from('sessions').select('id,starts_at,status').eq('activity_id', id).gte('starts_at', new Date(Date.now() - 864e5).toISOString()).order('starts_at').limit(30);
    setSessions(data || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function saveAct() {
    const { price, id, created_at, ...rest } = form;
    const row = { ...rest, price_cents: Math.round(parseFloat(price || 0) * 100), capacity: rest.capacity ? +rest.capacity : null,
      weekday: rest.frequency === 'weekly' ? +rest.weekday : null, start_time: rest.start_time || null, end_time: rest.end_time || null };
    const { error } = id ? await supabase.from('activities').update(row).eq('id', id) : await supabase.from('activities').insert(row);
    say(error ? error.message : 'Activité enregistrée.');
    if (!error) { setForm(null); load(); }
  }

  if (open) return <SessionDetail s={open} members={members} back={() => { setOpen(null); loadSessions(cur.id); }} say={say} />;
  if (form) return (
    <div className="card">
      <h3>{form.id ? 'Modifier' : 'Nouvelle'} activité</h3>
      <input placeholder="Nom" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <input placeholder="Description" value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <input type="number" step="0.5" placeholder="Tarif par séance (€)" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
      <input type="number" placeholder="Capacité max" value={form.capacity || ''} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
      <input placeholder="Lieu" value={form.location || ''} onChange={(e) => setForm({ ...form, location: e.target.value })} />
      <select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}><option value="once">Ponctuelle</option><option value="weekly">Hebdomadaire</option></select>
      {form.frequency === 'weekly' && <select value={form.weekday} onChange={(e) => setForm({ ...form, weekday: e.target.value })}>{dow.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>}
      <div className="row"><input style={{ width: '48%' }} type="time" value={form.start_time || ''} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /><input style={{ width: '48%' }} type="time" value={form.end_time || ''} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></div>
      <label className="muted"><input type="checkbox" style={{ width: 'auto' }} checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active</label>
      <div className="row"><button onClick={saveAct}>Enregistrer</button><button className="ghost" onClick={() => setForm(null)}>Annuler</button></div>
    </div>
  );

  return (<>
    <div className="row"><button onClick={() => setForm(emptyAct)}>➕ Nouvelle activité</button></div>
    {acts.map((a) => (
      <div className="card" key={a.id}>
        <h3>{a.name} {!a.active && <span className="badge failed">inactive</span>}</h3>
        <div className="muted">{eur(a.price_cents)} · {a.frequency === 'weekly' ? `chaque ${dow[a.weekday]?.toLowerCase()} ${a.start_time?.slice(0, 5) || ''}` : 'ponctuelle'}{a.capacity ? ` · ${a.capacity} places` : ''}</div>
        <div className="row">
          <button className="ghost" onClick={() => setForm({ ...a, price: a.price_cents / 100 })}>Modifier</button>
          <button className="ghost" onClick={() => { setCur(a); loadSessions(a.id); }}>Séances</button>
        </div>
        {cur?.id === a.id && (<div>
          <div className="row">
            <input type="datetime-local" style={{ width: 'auto' }} value={when} onChange={(e) => setWhen(e.target.value)} />
            <button onClick={async () => {
              const { error } = await supabase.from('sessions').insert({ activity_id: a.id, starts_at: new Date(when).toISOString() });
              say(error ? error.message : 'Séance ajoutée.'); if (!error) loadSessions(a.id);
            }}>Ajouter</button>
            <button className="ghost" onClick={async () => { const { data } = await adminFn('generate_sessions'); say(`${data?.created ?? 0} séance(s) générée(s).`); loadSessions(a.id); }}>Générer les prochaines</button>
          </div>
          {sessions.map((s) => <div className="card click" key={s.id} onClick={() => setOpen(s)}>{dt(s.starts_at)} <span className="badge">{s.status}</span></div>)}
        </div>)}
      </div>
    ))}
    <h3>Carnets</h3>
    {packs.map((k) => (
      <div className="card" key={k.id}>{k.name} · {k.credits} séances · {eur(k.price_cents)} {!k.active && <span className="badge failed">inactif</span>}
        <div className="row"><button className="link" onClick={async () => { await supabase.from('packs').update({ active: !k.active }).eq('id', k.id); load(); }}>{k.active ? 'Désactiver' : 'Activer'}</button></div></div>
    ))}
    <details className="card"><summary>➕ Nouveau carnet</summary>
      <input placeholder="Nom (ex : Carnet 10 badminton)" value={pk.name} onChange={(e) => setPk({ ...pk, name: e.target.value })} />
      <input type="number" placeholder="Nombre de séances" value={pk.credits} onChange={(e) => setPk({ ...pk, credits: e.target.value })} />
      <input type="number" step="0.5" placeholder="Prix (€)" value={pk.price} onChange={(e) => setPk({ ...pk, price: e.target.value })} />
      <select value={pk.activity_id} onChange={(e) => setPk({ ...pk, activity_id: e.target.value })}><option value="">Toutes activités</option>{acts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <input type="number" placeholder="Validité en jours (vide = illimitée)" value={pk.validity_days} onChange={(e) => setPk({ ...pk, validity_days: e.target.value })} />
      <button onClick={async () => {
        const { error } = await supabase.from('packs').insert({ name: pk.name, credits: +pk.credits, price_cents: Math.round(parseFloat(pk.price || 0) * 100), activity_id: pk.activity_id || null, validity_days: pk.validity_days ? +pk.validity_days : null });
        say(error ? error.message : 'Carnet créé.'); if (!error) load();
      }}>Créer</button>
    </details>
  </>);
}

function SessionDetail({ s, members, back, say }) {
  const [regs, setRegs] = useState([]);
  const [stat, setStat] = useState(null);
  const [add, setAdd] = useState('');
  const load = useCallback(async () => {
    const [r, st] = await Promise.all([
      supabase.from('registrations').select('id,attended,payment_method,members(first_name,last_name,email)').eq('session_id', s.id).eq('status', 'confirmed'),
      supabase.from('session_stats').select('*').eq('session_id', s.id).single(),
    ]);
    setRegs(r.data || []); setStat(st.data);
  }, [s.id]);
  useEffect(() => { load(); }, [load]);
  const mark = async (id, v) => { await supabase.from('registrations').update({ attended: v }).eq('id', id); load(); };
  const pm = { credits: 'crédit', helloasso: 'HelloAsso', manual: 'manuel' };

  return (<>
    <button className="link" onClick={back}>← Retour</button>
    <div className="card"><h3>Séance du {dt(s.starts_at)}</h3>
      {stat && <div className="muted">{stat.registered} inscrits · {stat.paid_helloasso} HelloAsso · {stat.paid_credits} crédits · {stat.present} présents · {stat.absent} absents · recettes {eur(stat.revenue_cents)}</div>}
      <div className="row"><button className="ghost" onClick={() => csv('participants.csv', [['Nom', 'Email', 'Paiement', 'Présence'], ...regs.map((r) => [fullName(r.members), r.members?.email, pm[r.payment_method], r.attended === null ? '' : r.attended ? 'présent' : 'absent'])])}>Exporter CSV</button></div></div>
    {regs.map((r) => (
      <div className="card" key={r.id}><b>{fullName(r.members)}</b> <span className="muted">· {pm[r.payment_method]}</span>
        <div className="row">
          <button className={r.attended === true ? '' : 'ghost'} onClick={() => mark(r.id, true)}>Présent</button>
          <button className={r.attended === false ? '' : 'ghost'} onClick={() => mark(r.id, false)}>Absent</button>
          <button className="link" onClick={async () => {
            const { data, error } = await supabase.rpc('cancel_registration', { p_registration: r.id });
            say(error ? error.message : data === 'cancelled_refunded' ? 'Retiré, crédit remboursé.' : 'Retiré.'); load();
          }}>Retirer</button>
        </div></div>
    ))}
    <div className="card"><h3>Inscrire manuellement</h3>
      <select value={add} onChange={(e) => setAdd(e.target.value)}><option value="">Choisir un adhérent…</option>{members.map((m) => <option key={m.id} value={m.id}>{fullName(m)}</option>)}</select>
      <button disabled={!add} onClick={async () => {
        const { error } = await supabase.from('registrations').insert({ session_id: s.id, member_id: add, payment_method: 'manual' });
        say(error ? (error.code === '23505' ? 'Déjà inscrit.' : error.message) : 'Inscrit.'); setAdd(''); load();
      }}>Inscrire</button></div>
  </>);
}

/* ---------- Finances ---------- */
function Finance() {
  const [pays, setPays] = useState([]);
  const [st, setSt] = useState('');
  const [k, setK] = useState({});
  const [mm, setMm] = useState(null);
  useEffect(() => {
    (async () => {
      const H = { count: 'exact', head: true };
      const [p, deb, buy, run] = await Promise.all([
        supabase.from('payments').select('id,amount_cents,refunded_cents,status,kind,created_at,helloasso_payment_id,members(first_name,last_name,email),activities(name),packs(name)').order('created_at', { ascending: false }).limit(300),
        supabase.from('credit_ledger').select('id', H).eq('reason', 'debit'),
        supabase.from('credit_ledger').select('id', H).eq('reason', 'pack_purchase'),
        supabase.from('sync_runs').select('mismatches,started_at').order('id', { ascending: false }).limit(1),
      ]);
      setPays(p.data || []); setK({ deb: deb.count, buy: buy.count }); setMm(run.data?.[0] || null);
    })();
  }, []);
  const shown = st ? pays.filter((p) => p.status === st) : pays;
  const sum = (s) => pays.filter((p) => p.status === s).reduce((n, p) => n + p.amount_cents, 0);
  return (<>
    <div className="grid">
      {[['Encaissé', eur(sum('paid'))], ['Remboursé', eur(sum('refunded'))], ['Carnets achetés', k.buy], ['Crédits consommés', k.deb]].map(([l, v]) => <div className="card stat" key={l}><div className="muted">{l}</div><div className="big">{v ?? '…'}</div></div>)}
    </div>
    <div className="card">Écarts avec HelloAsso (dernière synchro) : <b className={mm?.mismatches ? 'neg' : 'pos'}>{mm ? mm.mismatches : 'aucune synchro'}</b></div>
    <div className="row">
      <select value={st} onChange={(e) => setSt(e.target.value)}><option value="">Tous statuts</option>{['pending', 'paid', 'failed', 'abandoned', 'refunded'].map((s) => <option key={s}>{s}</option>)}</select>
      <button className="ghost" onClick={() => csv('paiements.csv', [['Date', 'Adhérent', 'Objet', 'Montant', 'Statut', 'ID HelloAsso'], ...shown.map((p) => [p.created_at, fullName(p.members), p.kind === 'pack' ? p.packs?.name : p.activities?.name, p.amount_cents / 100, p.status, p.helloasso_payment_id])])}>Exporter CSV</button>
    </div>
    {shown.map((p) => (
      <div className="card" key={p.id}><b>{eur(p.amount_cents)}</b> · {fullName(p.members)} <span className={`badge ${p.status}`}>{p.status}</span>
        <div className="muted">{p.kind === 'pack' ? p.packs?.name : p.activities?.name} · {dt(p.created_at)}</div></div>
    ))}
  </>);
}

/* ---------- Paramètres et intégrations ---------- */
function Integrations({ say }) {
  const [test, setTest] = useState(null);
  const [db, setDb] = useState('…');
  const [fn, setFn] = useState('…');
  const [sets, setSets] = useState({});
  const [runs, setRuns] = useState([]);
  const [last, setLast] = useState(null);
  const [busy, setBusy] = useState('');
  const url = import.meta.env.VITE_SUPABASE_URL;

  const load = useCallback(async () => {
    const [s, r, p, probe] = await Promise.all([
      supabase.from('integration_settings').select('key,value'),
      supabase.from('sync_runs').select('*').order('id', { ascending: false }).limit(8),
      supabase.from('payments').select('paid_at').eq('status', 'paid').order('paid_at', { ascending: false }).limit(1),
      supabase.from('profiles').select('id', { head: true, count: 'exact' }),
    ]);
    setSets(Object.fromEntries((s.data || []).map((x) => [x.key, x.value])));
    setRuns(r.data || []); setLast(p.data?.[0]?.paid_at || null);
    setDb(probe.error ? 'Erreur' : 'OK');
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(action) {
    setBusy(action);
    const { data, error } = await adminFn(action);
    setBusy('');
    if (error) { setFn('Erreur'); say('Edge Function injoignable : est-elle déployée avec ses secrets ?'); return; }
    setFn('OK');
    if (action === 'test') setTest(data);
    if (action === 'checkout_check') say(data.ok ? 'Autorisation Checkout OK ✅' : `Checkout refusé : ${data.error}`);
    if (action === 'sync') say(`Synchro : ${data.fetched} paiement(s) vérifié(s), ${data.mismatches} écart(s)${data.error ? ' · erreurs, voir les logs' : ''}.`);
    load();
  }
  const lt = test || sets.helloasso_last_test;
  const dot = (ok) => <span className={ok ? 'pos' : 'neg'}>{ok ? '● ' : '● '}</span>;

  return (<>
    <div className="card"><h3>Supabase</h3>
      <div className="muted">URL : {url}</div>
      <div>{dot(true)}Authentification : OK (tu es connecté)</div>
      <div>{dot(db === 'OK')}Base de données : {db}</div>
      <div>{dot(fn === 'OK')}Edge Functions : {fn === '…' ? 'non testé (lance un test HelloAsso)' : fn}</div>
      <p className="muted">Seule la clé publique (anon) est utilisée dans l'application. La clé service_role reste côté serveur.</p></div>

    <div className="card"><h3>HelloAsso</h3>
      {lt ? (<>
        <div>{dot(lt.ok)}Connexion : {lt.ok ? 'OK' : 'échec'} · {lt.env} · {lt.slug}{lt.orgName ? ` · ${lt.orgName}` : ''}</div>
        {lt.error && <div className="neg">{lt.error}</div>}
        <div className="muted">Testé le {dt(lt.at)}</div>
      </>) : <div className="muted">Pas encore testé.</div>}
      <div className="muted">Dernier paiement reçu : {dt(last)} · Dernière synchro : {sets.helloasso_last_sync ? dt(sets.helloasso_last_sync.at) : '—'}</div>
      <div className="row">
        <button disabled={!!busy} onClick={() => run('test')}>Tester la connexion</button>
        <button className="ghost" disabled={!!busy} onClick={() => run('checkout_check')}>Vérifier Checkout</button>
        <button className="ghost" disabled={!!busy} onClick={() => run('sync')}>Synchroniser</button>
      </div>
      <p className="muted">« Vérifier Checkout » crée un test de 1 € jamais encaissé (expire seul en 15 min).</p>
    </div>

    <div className="card"><h3>URL de notification (webhook)</h3>
      <code style={{ wordBreak: 'break-all' }}>{url}/functions/v1/helloasso-webhook?token=TON_WEBHOOK_TOKEN</code>
      <p className="muted">À renseigner dans HelloAsso (espace admin → API / notifications). Remplace TON_WEBHOOK_TOKEN par la valeur de ton secret.</p></div>

    <details className="card"><summary>🔐 Configurer les secrets (une seule fois)</summary>
      <p className="muted">Les secrets ne peuvent pas être saisis depuis cette page : ils se configurent côté Supabase, pour qu'ils ne transitent jamais par le navigateur.</p>
      <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{`supabase secrets set \\
  HELLOASSO_CLIENT_ID=... \\
  HELLOASSO_CLIENT_SECRET=... \\
  HELLOASSO_ORG_SLUG=... \\
  HELLOASSO_ENV=sandbox \\
  SITE_URL=https://ton-site \\
  WEBHOOK_TOKEN=... \\
  CRON_SECRET=...`}</pre>
      <p className="muted">Ou dans le dashboard Supabase : Edge Functions → Secrets. Passe HELLOASSO_ENV=production seulement après tes tests sandbox.</p></details>

    <h3>Historique des synchronisations</h3>
    {runs.map((r) => <div className="card" key={r.id}>{dt(r.started_at)} · {r.fetched} paiement(s) · {r.mismatches} écart(s) {r.error ? <span className="neg">· erreur</span> : <span className="pos">· OK</span>}</div>)}
  </>);
}

/* ---------- Logs ---------- */
function Logs() {
  const [logs, setLogs] = useState([]);
  const [hooks, setHooks] = useState([]);
  const [lvl, setLvl] = useState('');
  const load = useCallback(async () => {
    let q = supabase.from('system_logs').select('*').order('id', { ascending: false }).limit(100);
    if (lvl) q = q.eq('level', lvl);
    const [l, h] = await Promise.all([q, supabase.from('webhook_events').select('id,event_type,received_at,processed_at,error').order('id', { ascending: false }).limit(30)]);
    setLogs(l.data || []); setHooks(h.data || []);
  }, [lvl]);
  useEffect(() => { load(); }, [load]);
  return (<>
    <div className="row"><select value={lvl} onChange={(e) => setLvl(e.target.value)}><option value="">Tous niveaux</option><option>info</option><option>warn</option><option>error</option></select><button className="ghost" onClick={load}>Rafraîchir</button></div>
    {logs.map((l) => <div className="card" key={l.id}><span className={`badge ${l.level === 'error' ? 'failed' : l.level === 'info' ? 'paid' : ''}`}>{l.level}</span> <b>{l.source}</b> · {l.message}<div className="muted">{dt(l.created_at)}{l.details ? ` · ${JSON.stringify(l.details).slice(0, 160)}` : ''}</div></div>)}
    <h3>Webhooks reçus</h3>
    {hooks.map((h) => <div className="card" key={h.id}>{h.event_type} · {dt(h.received_at)} {h.error ? <span className="neg">· {h.error}</span> : h.processed_at ? <span className="pos">· traité</span> : '· en attente'}</div>)}
  </>);
}

/* ---------- Coque admin ---------- */
export default function Admin({ onExit }) {
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState('');
  const say = (m) => { setToast(m); setTimeout(() => setToast(''), 4500); };
  const Page = { overview: Overview, members: Members, activities: Activities, finance: Finance, integrations: Integrations, logs: Logs }[tab];
  return (
    <div className="wrap wide">
      {toast && <div className="toast">{toast}</div>}
      <header className="top"><h1>Am'Sports · Admin</h1><button className="link" onClick={onExit}>← Espace adhérent</button></header>
      <Page say={say} />
      <nav className="tabs">
        {[['overview', '📊', 'Vue'], ['members', '👥', 'Adhérents'], ['activities', '🏸', 'Activités'], ['finance', '💶', 'Finances'], ['integrations', '🔌', 'Intégr.'], ['logs', '📜', 'Logs']].map(([k, i, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{i}<br /><small>{l}</small></button>
        ))}
      </nav>
    </div>
  );
}
