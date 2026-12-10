import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Modal, StyleSheet, Alert, StatusBar, Platform, ActivityIndicator, RefreshControl, KeyboardAvoidingView } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

const C = { bg: '#F2F7F5', sf: '#FFFFFF', ink: '#0F2A27', mu: '#5E7773', bd: '#D5E3DF', pr: '#0E7C66', wn: '#C98400', dg: '#C0392B' };
const SES_KEY = 'sehatkini_session', URL_KEY = 'sehatkini_url';
// Emulator Android memakai 10.0.2.2 untuk menjangkau komputer. HP asli: isi IP komputer, mis. http://192.168.1.10:3000Select-String -Path 
const DEFAULT_URL = Platform.OS === 'android' ? 'http://10.0.2.2:3001' : 'http://localhost:3001';

// f: [kolom, label, jenis, opsi atau resource rujukan]
const CFG = {
  pasien: { t: 'Pasien', skip: ['nama'], title: (r) => r.nama, req: ['nama', 'nik', 'lahir'], f: [['nama', 'Nama lengkap'], ['nik', 'NIK (16 digit)'], ['lahir', 'Tanggal lahir (YYYY-MM-DD)'], ['gol', 'Golongan darah', 'select', ['A', 'B', 'AB', 'O']], ['telp', 'Telepon']] },
  dokter: { t: 'Dokter', skip: ['nama'], title: (r) => r.nama, req: ['nama', 'spes'], f: [['nama', 'Nama dokter'], ['spes', 'Spesialisasi'], ['status', 'Status', 'select', ['Online', 'Sibuk', 'Offline']]] },
  konsultasi: { t: 'Konsultasi', skip: ['tipe', 'pasien_id'], title: (r, n) => `${r.tipe} · ${n('pasien', r.pasien_id)}`, req: ['pasien_id', 'dokter_id', 'jadwal'], f: [['pasien_id', 'Pasien', 'ref', 'pasien'], ['dokter_id', 'Dokter', 'ref', 'dokter'], ['tipe', 'Tipe', 'select', ['Chat', 'Video']], ['jadwal', 'Jadwal (YYYY-MM-DD HH:MM)', 'dt'], ['status', 'Status', 'select', ['Terjadwal', 'Berlangsung', 'Selesai', 'Dibatalkan']]] },
  rekam_medis: { t: 'Rekam Medis', skip: ['diagnosis'], title: (r) => r.diagnosis, req: ['pasien_id', 'diagnosis'], f: [['pasien_id', 'Pasien', 'ref', 'pasien'], ['tgl', 'Tanggal (YYYY-MM-DD)'], ['diagnosis', 'Diagnosis'], ['resep', 'Resep / terapi', 'multi'], ['catatan', 'Catatan klinis', 'multi']] },
};
const STAFF_TABS = [['home', '🏠', 'Beranda'], ['pasien', '🧑', 'Pasien'], ['dokter', '🩺', 'Dokter'], ['konsultasi', '💬', 'Konsul'], ['rekam_medis', '📋', 'EMR'], ['infra', '⚙️', 'Infra']];
const TABS = { admin: STAFF_TABS, dokter: STAFF_TABS, pasien: [['konsultasi', '💬', 'Konsul'], ['rekam_medis', '📋', 'Rekam'], ['dokter', '🩺', 'Dokter']] };
const CAN = {
  add: (p, k) => p === 'admin' || (p === 'dokter' && k !== 'dokter') || (p === 'pasien' && k === 'konsultasi'),
  edit: (p, k) => p === 'admin' || (p === 'dokter' && k !== 'dokter'),
  del: (p) => p === 'admin',
};
const statusColor = (v) => ({ Online: C.pr, Berlangsung: C.pr, Selesai: C.pr, Sibuk: C.wn, Terjadwal: C.wn, Offline: C.dg, Dibatalkan: C.dg }[v]);
const p2 = (n) => String(n).padStart(2, '0');
const fmtDt = (s) => { const d = new Date(s); return isNaN(d) ? String(s) : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const want = (u) => ({ chat: Math.min(20, Math.max(2, Math.ceil(u / 500))), video: Math.min(30, Math.max(2, Math.ceil(u / 150))) });
const CAP = { chat: 500, video: 150 };
const elect = (ns) => {
  ns = ns.map((n) => (!n.up && n.role === 'Primary' ? { ...n, role: 'Replika' } : n));
  if (!ns.some((n) => n.up && n.role === 'Primary')) {
    const best = ns.filter((n) => n.up).sort((a, b) => b.v - a.v)[0];
    if (best) ns = ns.map((n) => (n.name === best.name ? { ...n, role: 'Primary' } : n));
  }
  return ns;
};

export default function App() {
  return (<SafeAreaProvider><Root /></SafeAreaProvider>);
}

function Root() {
  const [ses, setSes] = useState(null); // {url, token, user}
  const sref = useRef(null);
  const [boot, setBoot] = useState(true);
  const [db, setDb] = useState({ pasien: [], dokter: [], konsultasi: [], rekam_medis: [], ringkasan: null, detail: [] });
  const [tab, setTab] = useState(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState('');
  // simulasi infrastruktur
  const [nodes, setNodes] = useState([{ name: 'db-primary', role: 'Primary', up: true, v: 0 }, { name: 'db-replica-1', role: 'Replika', up: true, v: 0 }, { name: 'db-replica-2', role: 'Replika', up: true, v: 0 }]);
  const verRef = useRef(0);
  const [users, setUsers] = useState(800);
  const [pods, setPods] = useState({ chat: 2, video: 2 });

  const peran = ses?.user?.peran;
  const tabs = peran ? TABS[peran] : [];

  const call = async (method, path, body) => {
    const s = sref.current; const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(s.url + path, { method, signal: ctl.signal, headers: { 'Content-Type': 'application/json', ...(s.token ? { Authorization: 'Bearer ' + s.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
      if (res.status === 204) return null;
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && s.token) { logout(); throw new Error('Sesi berakhir. Silakan masuk lagi.'); }
      if (!res.ok) throw new Error(data.error || `Permintaan gagal (${res.status})`);
      return data;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Server tidak merespons. Periksa alamat server dan koneksi.');
      if (e.message === 'Network request failed') throw new Error('Tidak bisa terhubung ke server. Periksa alamat server dan pastikan API berjalan.');
      throw e;
    } finally { clearTimeout(to); }
  };

  const load = useCallback(async (fresh) => {
    const f = fresh ? '&fresh=1' : '';
    try {
      const [pasien, dokter, konsultasi, rekam_medis] = await Promise.all(['pasien', 'dokter', 'konsultasi', 'rekam_medis'].map((r) => call('GET', `/api/${r}?limit=200${f}`)));
      let ringkasan = null, detail = [];
      if (sref.current.user.peran !== 'pasien') [ringkasan, detail] = await Promise.all([call('GET', '/api/ringkasan'), call('GET', '/api/konsultasi-detail')]);
      setDb({ pasien, dokter, konsultasi, rekam_medis, ringkasan, detail });
    } catch (e) { Alert.alert('Gagal memuat data', e.message); }
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(SES_KEY).then(async (v) => {
      if (v) { const s = JSON.parse(v); sref.current = s; setSes(s); setTab(TABS[s.user.peran][0][0]); await load(); }
    }).catch(() => {}).finally(() => setBoot(false));
  }, []);
  useEffect(() => {
    const t = setInterval(() => setPods((p) => {
      const w = want(users), n = { ...p };
      for (const k in n) { if (n[k] < w[k]) n[k]++; else if (n[k] > w[k]) n[k]--; }
      return n.chat === p.chat && n.video === p.video ? p : n;
    }), 700);
    return () => clearInterval(t);
  }, [users]);
  useEffect(() => {
    if (tab !== 'infra' || !ses) return;
    setHealth('memeriksa…');
    fetch(ses.url + '/health').then((r) => r.json()).then((j) => setHealth(j.status === 'ok' ? `API dan database terhubung${j.replica ? ' (replika aktif)' : ''}` : 'Database tidak dapat dijangkau')).catch(() => setHealth('API tidak dapat dijangkau'));
  }, [tab]);

  const login = async (url, username, password) => {
    setBusy(true);
    try {
      url = url.trim().replace(/\/+$/, '');
      sref.current = { url, token: null };
      const r = await call('POST', '/auth/login', { username, password });
      const s = { url, token: r.token, user: r.user };
      sref.current = s; await AsyncStorage.multiSet([[SES_KEY, JSON.stringify(s)], [URL_KEY, url]]);
      setSes(s); setTab(TABS[s.user.peran][0][0]); await load();
    } catch (e) { Alert.alert('Gagal masuk', e.message); } finally { setBusy(false); }
  };
  const logout = () => { AsyncStorage.removeItem(SES_KEY).catch(() => {}); sref.current = null; setSes(null); setTab(null); setForm(null); };

  const nameOf = (r, id) => (db[r].find((x) => x.id === id) || { nama: '(tidak ada)' }).nama;
  const show = (f, v) => (f[2] === 'ref' ? nameOf(f[3], v) : f[2] === 'dt' ? fmtDt(v) : v);
  const fields = (k) => CFG[k].f.filter((f) => !(peran === 'pasien' && (f[0] === 'pasien_id' || f[0] === 'status')));

  const openForm = (k, r) => {
    const d = {};
    fields(k).forEach((f) => { d[f[0]] = r ? (f[2] === 'dt' ? fmtDt(r[f[0]]) : r[f[0]] ?? '') : f[2] === 'select' ? f[3][0] : f[2] === 'ref' ? db[f[3]][0]?.id || '' : ''; });
    setForm({ k, id: r?.id, d });
  };
  const saveForm = async () => {
    const { k, id, d } = form, vis = fields(k).map((f) => f[0]);
    const miss = CFG[k].f.find((f) => vis.includes(f[0]) && CFG[k].req.includes(f[0]) && !String(d[f[0]] || '').trim());
    if (miss) return Alert.alert('Data belum lengkap', `Isi kolom "${miss[1]}" dulu.`);
    const body = { ...d };
    if (body.jadwal !== undefined) {
      const t = new Date(String(body.jadwal).trim().replace(' ', 'T'));
      if (isNaN(t)) return Alert.alert('Format jadwal salah', 'Tulis seperti 2026-10-25 14:30.');
      body.jadwal = t.toISOString();
    }
    setBusy(true);
    try { await call(id ? 'PUT' : 'POST', `/api/${k}${id ? '/' + id : ''}`, body); setForm(null); await load(true); }
    catch (e) { Alert.alert('Gagal menyimpan', e.message); } finally { setBusy(false); }
  };
  const remove = (k, id) => Alert.alert('Hapus data ini?', 'Tindakan ini tidak bisa dibatalkan.', [{ text: 'Batal' }, { text: 'Hapus', style: 'destructive', onPress: async () => { try { await call('DELETE', `/api/${k}/${id}`); await load(true); } catch (e) { Alert.alert('Gagal menghapus', e.message); } } }]);

  // simulasi replikasi
  const syncLater = (name) => setTimeout(() => setNodes((c) => c.map((x) => (x.name === name && x.up ? { ...x, v: verRef.current } : x))), 600 + Math.random() * 900);
  const simWrite = () => {
    const ns = elect(nodes), p = ns.find((n) => n.up && n.role === 'Primary');
    if (!p) return Alert.alert('Penulisan ditolak', 'Semua node mati. Hidupkan satu node.');
    const v = ++verRef.current;
    setNodes(ns.map((n) => (n.name === p.name ? { ...n, v } : n)));
    ns.forEach((n) => n.up && n.name !== p.name && syncLater(n.name));
  };
  const toggleNode = (i) => {
    const ns = nodes.map((n, j) => (j === i ? { ...n, up: !n.up, role: n.up ? n.role : 'Replika' } : n));
    setNodes(elect(ns)); if (!nodes[i].up) syncLater(nodes[i].name);
  };

  const Chip = ({ label, on, onPress }) => (<TouchableOpacity onPress={onPress} style={[s.chip, on && { backgroundColor: C.pr, borderColor: C.pr }]}><Text style={{ color: on ? '#fff' : C.ink }}>{label}</Text></TouchableOpacity>);

  const list = (k) => {
    const c = CFG[k], term = q.toLowerCase();
    const rows = db[k].filter((r) => !term || c.f.some((f) => String(show(f, r[f[0]]) ?? '').toLowerCase().includes(term)));
    return (<>
      <View style={s.row}><TextInput style={[s.input, { flex: 1 }]} placeholder={`Cari ${c.t.toLowerCase()}`} placeholderTextColor={C.mu} value={q} onChangeText={setQ} />
        {CAN.add(peran, k) && <TouchableOpacity style={s.btn} onPress={() => openForm(k)}><Text style={s.btnT}>{peran === 'pasien' ? 'Buat janji' : 'Tambah'}</Text></TouchableOpacity>}</View>
      {rows.length === 0 && <Text style={s.mu}>Belum ada data.</Text>}
      {rows.map((r) => (<View key={r.id} style={s.card}>
        <Text style={s.h}>{c.title(r, nameOf)}</Text>
        {c.f.filter((f) => !c.skip.includes(f[0]) && r[f[0]]).map((f) => (
          <Text key={f[0]} style={s.mu}>{f[1].split(' (')[0]}: <Text style={{ color: f[0] === 'status' ? statusColor(r[f[0]]) : C.ink, fontWeight: f[0] === 'status' ? '700' : '400' }}>{show(f, r[f[0]])}</Text></Text>))}
        {(CAN.edit(peran, k) || CAN.del(peran)) && <View style={[s.row, { marginTop: 10, marginBottom: 0 }]}>
          {CAN.edit(peran, k) && <TouchableOpacity style={s.btnG} onPress={() => openForm(k, r)}><Text style={{ color: C.ink }}>Ubah</Text></TouchableOpacity>}
          {CAN.del(peran) && <TouchableOpacity style={[s.btnG, { borderColor: C.dg }]} onPress={() => remove(k, r.id)}><Text style={{ color: C.dg }}>Hapus</Text></TouchableOpacity>}</View>}
      </View>))}</>);
  };

  const home = () => (<>
    <View style={s.grid}>{[['Pasien', db.ringkasan?.total_pasien], ['Dokter online', db.ringkasan?.dokter_online], ['Konsultasi aktif', db.ringkasan?.konsultasi_aktif], ['Rekam medis', db.ringkasan?.total_rekam_medis]].map(([l, n]) => (
      <View key={l} style={[s.card, s.half]}><Text style={s.big}>{n ?? '-'}</Text><Text style={s.mu}>{l}</Text></View>))}</View>
    <Text style={s.sec}>Konsultasi terbaru</Text>
    {db.detail.slice(0, 5).map((c) => (<View key={c.id} style={s.card}><Text style={s.h}>{c.tipe} · {c.dokter}</Text><Text style={s.mu}>{c.pasien} · {fmtDt(c.jadwal)}</Text><Text style={{ color: statusColor(c.status), fontWeight: '700' }}>{c.status}</Text></View>))}
    {db.detail.length === 0 && <Text style={s.mu}>Belum ada konsultasi.</Text>}</>);

  const infra = () => (<>
    <View style={s.card}><Text style={s.h}>Status server</Text><Text style={s.mu}>{health}</Text></View>
    <Text style={s.sec}>Simulasi replikasi data pasien</Text>
    <Text style={s.mu}>Peragaan konsep, tidak mengubah database asli. Matikan Primary lalu tekan Simulasikan penulisan untuk melihat failover.</Text>
    {nodes.map((n, i) => (<View key={n.name} style={[s.card, !n.up && { opacity: 0.55, borderColor: C.dg }]}>
      <Text style={s.h}>{n.name}</Text><Text style={{ color: n.up ? (n.role === 'Primary' ? C.pr : C.ink) : C.dg, fontWeight: '700' }}>{n.up ? n.role : 'Mati'}</Text>
      <Text style={s.mu}>Versi data v{n.v}{n.up && n.v < verRef.current ? ' (menyinkronkan…)' : ''}</Text>
      <TouchableOpacity style={[s.btnG, { marginTop: 8, alignSelf: 'flex-start' }]} onPress={() => toggleNode(i)}><Text style={{ color: C.ink }}>{n.up ? 'Matikan' : 'Hidupkan'}</Text></TouchableOpacity></View>))}
    <TouchableOpacity style={s.btn} onPress={simWrite}><Text style={s.btnT}>Simulasikan penulisan</Text></TouchableOpacity>
    <Text style={s.sec}>Simulasi autoscale: {users.toLocaleString('id-ID')} pengguna aktif</Text>
    <View style={s.row}>{[['Normal', 800], ['Musim flu', 5000], ['Pandemi', 18000]].map(([l, v]) => <Chip key={l} label={l} on={users === v} onPress={() => setUsers(v)} />)}</View>
    <View style={s.row}><TouchableOpacity style={s.btnG} onPress={() => setUsers((u) => Math.max(100, u - 1000))}><Text style={{ color: C.ink }}>− 1.000</Text></TouchableOpacity><TouchableOpacity style={s.btnG} onPress={() => setUsers((u) => Math.min(20000, u + 1000))}><Text style={{ color: C.ink }}>+ 1.000</Text></TouchableOpacity></View>
    {[['chat', 'Layanan obrolan'], ['video', 'Layanan video (WebRTC)']].map(([k, l]) => { const u = Math.min(100, Math.round(users / (pods[k] * CAP[k]) * 100)); return (
      <View key={k} style={s.card}><Text style={s.h}>{l}</Text><Text style={s.mu}>{pods[k]} pod aktif · target {want(users)[k]} · {CAP[k]} sesi per pod</Text>
        <View style={s.pods}>{Array.from({ length: pods[k] }, (_, i) => <View key={i} style={s.pod} />)}</View>
        <View style={s.bar}><View style={[s.fill, { width: u + '%' }]} /></View><Text style={s.mu}>Utilisasi {u}%</Text></View>); })}</>);

  if (boot) return <View style={[s.root, { justifyContent: 'center' }]}><ActivityIndicator size="large" color={C.pr} /></View>;
  if (!ses) return <Login onLogin={login} busy={busy} />;

  const title = tab === 'home' ? 'Beranda' : tab === 'infra' ? 'Infrastruktur' : CFG[tab]?.t;
  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="dark-content" />
      <View style={s.top}><View style={s.topLeft}><Text style={s.logo}>✚ SehatKini</Text><Text style={s.mu} numberOfLines={1} ellipsizeMode="tail">{ses.user.nama} · {peran}</Text></View>
        <TouchableOpacity style={[s.btnG, { flexShrink: 0 }]} onPress={logout}><Text style={{ color: C.ink }}>Keluar</Text></TouchableOpacity></View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(true)} tintColor={C.pr} />}>
        <Text style={s.title}>{title}</Text>
        {tab === 'home' ? home() : tab === 'infra' ? infra() : tab ? list(tab) : null}
      </ScrollView>
      <View style={s.tabs}>{tabs.map(([k, ic, l]) => (<TouchableOpacity key={k} style={s.tab} onPress={() => { setTab(k); setQ(''); }}>
        <Text style={{ fontSize: 20, opacity: tab === k ? 1 : 0.5 }}>{ic}</Text><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontSize: 11, color: tab === k ? C.pr : C.mu, fontWeight: tab === k ? '700' : '400' }}>{l}</Text></TouchableOpacity>))}</View>
      <Modal visible={!!form} animationType="slide" onRequestClose={() => setForm(null)}>
        <SafeAreaView style={s.root}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {form && (<ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <Text style={s.title}>{form.id ? 'Ubah' : peran === 'pasien' ? 'Buat janji' : 'Tambah'} {CFG[form.k].t.toLowerCase()}</Text>
            {fields(form.k).map((f) => (<View key={f[0]} style={{ marginBottom: 12 }}><Text style={s.lbl}>{f[1]}</Text>
              {f[2] === 'select' ? <View style={s.wrap}>{f[3].map((o) => <Chip key={o} label={o} on={form.d[f[0]] === o} onPress={() => setForm({ ...form, d: { ...form.d, [f[0]]: o } })} />)}</View>
                : f[2] === 'ref' ? <View style={s.wrap}>{db[f[3]].map((o) => <Chip key={o.id} label={o.nama} on={form.d[f[0]] === o.id} onPress={() => setForm({ ...form, d: { ...form.d, [f[0]]: o.id } })} />)}</View>
                : <TextInput style={[s.input, f[2] === 'multi' && { height: 80, textAlignVertical: 'top' }]} multiline={f[2] === 'multi'} value={String(form.d[f[0]] ?? '')} onChangeText={(t) => setForm({ ...form, d: { ...form.d, [f[0]]: t } })} />}
            </View>))}
            <View style={s.row}><TouchableOpacity style={s.btnG} onPress={() => setForm(null)}><Text style={{ color: C.ink }}>Batal</Text></TouchableOpacity>
              <TouchableOpacity style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={saveForm}><Text style={s.btnT}>{busy ? 'Menyimpan…' : 'Simpan'}</Text></TouchableOpacity></View>
          </ScrollView>)}
        </KeyboardAvoidingView></SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function Login({ onLogin, busy }) {
  const [url, setUrl] = useState(DEFAULT_URL), [u, setU] = useState(''), [p, setP] = useState('');
  useEffect(() => { AsyncStorage.getItem(URL_KEY).then((v) => v && setUrl(v)).catch(() => {}); }, []);
  return (
    <SafeAreaView style={s.root}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 24, justifyContent: 'center', flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        <Text style={[s.logo, { fontSize: 32 }]}>✚ SehatKini</Text>
        <Text style={[s.mu, { marginBottom: 24 }]}>Konsultasi dokter dan rekam medis dalam satu aplikasi.</Text>
        <Text style={s.lbl}>Alamat server</Text><TextInput style={s.input} value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Text style={[s.lbl, { marginTop: 12 }]}>Username</Text><TextInput style={s.input} value={u} onChangeText={setU} autoCapitalize="none" autoCorrect={false} />
        <Text style={[s.lbl, { marginTop: 12 }]}>Password</Text><TextInput style={s.input} value={p} onChangeText={setP} secureTextEntry autoCapitalize="none" onSubmitEditing={() => onLogin(url, u, p)} />
        <TouchableOpacity style={[s.btn, { marginTop: 20, alignItems: 'center', alignSelf: 'stretch' }, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => onLogin(url, u, p)}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnT}>Masuk</Text>}</TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView></SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, backgroundColor: C.sf, borderBottomWidth: 1, borderColor: C.bd },
  topLeft: { flex: 1, marginRight: 8 },
  logo: { fontSize: 20, fontWeight: '800', color: C.pr }, title: { fontSize: 24, fontWeight: '800', color: C.ink, marginBottom: 12 },
  sec: { fontSize: 17, fontWeight: '700', color: C.ink, marginTop: 16, marginBottom: 8 },
  card: { backgroundColor: C.sf, borderWidth: 1, borderColor: C.bd, borderRadius: 12, padding: 14, marginBottom: 10 },
  h: { fontSize: 16, fontWeight: '700', color: C.ink, marginBottom: 2 }, mu: { color: C.mu, fontSize: 14, marginBottom: 2 }, big: { fontSize: 28, fontWeight: '800', color: C.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, half: { width: '47.5%', marginBottom: 0 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { backgroundColor: C.sf, borderWidth: 1, borderColor: C.bd, borderRadius: 10, padding: 10, fontSize: 15, color: C.ink }, lbl: { color: C.mu, fontSize: 13, marginBottom: 4 },
  btn: { backgroundColor: C.pr, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 10, alignSelf: 'flex-start', flexShrink: 0, minWidth: 80 },
  btnT: { color: '#fff', fontWeight: '700' },
  btnG: { borderWidth: 1, borderColor: C.bd, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 10, alignSelf: 'flex-start', flexShrink: 0, minWidth: 70 },
  chip: { borderWidth: 1, borderColor: C.bd, backgroundColor: C.sf, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 99 },
  tabs: { flexDirection: 'row', backgroundColor: C.sf, borderTopWidth: 1, borderColor: C.bd }, tab: { flex: 1, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 2 },
  pods: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginVertical: 8 }, pod: { width: 16, height: 16, borderRadius: 4, backgroundColor: C.pr },
  bar: { height: 8, backgroundColor: C.bd, borderRadius: 4, overflow: 'hidden' }, fill: { height: 8, backgroundColor: C.pr },
});
