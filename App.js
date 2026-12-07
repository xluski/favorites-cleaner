import React, { useRef, useState, useMemo } from 'react';
import {
  View, Text, Pressable, FlatList, TextInput, Image, SafeAreaView,
  Share, Alert, ActivityIndicator, Switch, StyleSheet, Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { WebView } from 'react-native-webview';

const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const SPEEDS = [
  { key: 'safe', label: 'Safe', ms: 4000 },
  { key: 'normal', label: 'Normal', ms: 2500 },
  { key: 'fast', label: 'Fast', ms: 1500 },
];

// Runs on the favorites page: scrolls to load everything, then reports every video link.
const COLLECT_JS = `
(async function () {
  const post = (o) => window.ReactNativeWebView.postMessage(JSON.stringify(o));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const seen = new Map();
    let still = 0, lastSize = 0;
    for (let i = 0; i < 300 && still < 4; i++) {
      const links = document.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]');
      links.forEach((a) => {
        const url = a.href.split('?')[0];
        if (seen.has(url)) return;
        const img = a.querySelector('img');
        const m = url.match(/@([^/]+)\\//);
        seen.set(url, {
          url: url,
          creator: m ? '@' + m[1] : '',
          thumb: img ? img.src : '',
          caption: img ? (img.alt || '') : '',
        });
      });
      post({ type: 'progress', count: seen.size });
      if (links.length) links[links.length - 1].scrollIntoView({ block: 'end' });
      window.scrollTo(0, document.body.scrollHeight);
      await sleep(1300);
      if (seen.size === lastSize) still++; else still = 0;
      lastSize = seen.size;
    }
    post({ type: 'collected', items: Array.from(seen.values()) });
  } catch (e) {
    post({ type: 'error', message: String(e) });
  }
})();
true;
`;

// Runs on a single video page: finds the favorite button and unfavorites only if it is currently favorited.
const CLICK_JS = `
(async function () {
  const post = (o) => window.ReactNativeWebView.postMessage(JSON.stringify(o));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const find = () => Array.from(document.querySelectorAll('button, [role="button"]')).find((b) =>
      /favorite|bookmark|collect/i.test((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-e2e') || ''))
    );
    let btn = null;
    for (let i = 0; i < 20 && !btn; i++) {
      btn = find();
      if (!btn) await sleep(500);
    }
    if (!btn) { post({ type: 'result', ok: false, reason: 'Favorite button not found' }); return; }
    const label = btn.getAttribute('aria-label') || '';
    const isOn = btn.getAttribute('aria-pressed') === 'true' || /remove|unfavorite|collected/i.test(label);
    if (!isOn) { post({ type: 'result', ok: false, reason: 'Not favorited or unknown state: ' + label }); return; }
    btn.click();
    await sleep(900);
    post({ type: 'result', ok: true });
  } catch (e) {
    post({ type: 'result', ok: false, reason: String(e) });
  }
})();
true;
`;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export default function App() {
  const webRef = useRef(null);
  const loadResolver = useRef(null);
  const resultResolver = useRef(null);
  const stopRef = useRef(false);

  const [screen, setScreen] = useState('browser'); // 'browser' | 'list'
  const [loading, setLoading] = useState(false);
  const [loadCount, setLoadCount] = useState(0);
  const [videos, setVideos] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [query, setQuery] = useState('');
  const [newestFirst, setNewestFirst] = useState(true);
  const [backup, setBackup] = useState(true);
  const [speed, setSpeed] = useState('normal');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [status, setStatus] = useState('');
  const [lastFailure, setLastFailure] = useState('');

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = videos.filter((v) => !q || (v.creator + ' ' + v.caption).toLowerCase().includes(q));
    return newestFirst ? list : [...list].reverse();
  }, [videos, query, newestFirst]);

  const allShownSelected = shown.length > 0 && shown.every((v) => selected.has(v.url));

  function onMessage(e) {
    let msg;
    try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (msg.type === 'progress') setLoadCount(msg.count);
    if (msg.type === 'collected') {
      setLoading(false);
      setVideos(msg.items);
      setSelected(new Set());
      setStatus(msg.items.length ? '' : 'No videos found. Open your Favorites tab first, then try again.');
      if (msg.items.length) setScreen('list');
    }
    if (msg.type === 'error') { setLoading(false); setStatus('Something went wrong: ' + msg.message); }
    if (msg.type === 'result' && resultResolver.current) {
      resultResolver.current(msg);
      resultResolver.current = null;
    }
  }

  function loadFavorites() {
    setStatus('');
    setLoadCount(0);
    setLoading(true);
    webRef.current?.injectJavaScript(COLLECT_JS);
  }

  function toggle(url) {
    if (running) return;
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(url) ? next.delete(url) : next.add(url);
      return next;
    });
  }

  function toggleAllShown() {
    if (running) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (allShownSelected) shown.forEach((v) => next.delete(v.url));
      else shown.forEach((v) => next.add(v.url));
      return next;
    });
  }

  function confirmRemove() {
    const n = selected.size;
    if (!n) { setStatus('Select at least one video first.'); return; }
    Alert.alert(
      `Remove ${n} video${n > 1 ? 's' : ''} from favorites?`,
      'This unfavorites them on TikTok. It can\u2019t be undone from here.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: runRemoval },
      ]
    );
  }

  async function runRemoval() {
    const targets = videos.filter((v) => selected.has(v.url));
    if (backup) {
      try { await Share.share({ message: targets.map((t) => t.url).join('\n'), title: 'Favorites backup' }); } catch {}
    }
    const delay = SPEEDS.find((s) => s.key === speed).ms;
    stopRef.current = false;
    setRunning(true);
    setStatus('');
    setLastFailure('');
    let done = 0, failed = 0;
    setProgress({ done: 0, total: targets.length, failed: 0 });
    const removedUrls = [];

    for (const t of targets) {
      if (stopRef.current) break;
      const loaded = new Promise((res) => { loadResolver.current = res; setTimeout(res, 15000); });
      webRef.current?.injectJavaScript(`window.location.href = ${JSON.stringify(t.url)}; true;`);
      await loaded;
      await wait(1200);
      const result = await new Promise((res) => {
        resultResolver.current = res;
        setTimeout(() => res({ ok: false, reason: 'Timed out' }), 20000);
        webRef.current?.injectJavaScript(CLICK_JS);
      });
      if (result.ok) { done++; removedUrls.push(t.url); } else { failed++; setLastFailure(result.reason || ''); }
      setProgress({ done: done + failed, total: targets.length, failed });
      await wait(delay + Math.random() * 1200);
    }

    setVideos((prev) => prev.filter((v) => !removedUrls.includes(v.url)));
    setSelected(new Set());
    setRunning(false);
    setStatus(
      (stopRef.current ? 'Stopped. ' : 'Done. ') +
      `Removed ${removedUrls.length}` + (failed ? `, ${failed} failed.` : '.')
    );
  }

  const webStyle =
    screen === 'browser' ? styles.webFull : running ? styles.webPreview : styles.webHidden;

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="auto" />

      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Favorites cleaner</Text>
          <Text style={styles.sub}>
            {screen === 'browser' ? 'Log in, then open your Favorites tab' : `${videos.length} in favorites, ${selected.size} selected`}
          </Text>
        </View>
        {screen === 'list' && !running && (
          <Pressable style={styles.btnGhost} onPress={() => setScreen('browser')}>
            <Text style={styles.btnGhostText}>Back to TikTok</Text>
          </Pressable>
        )}
      </View>

      <View style={webStyle}>
        <WebView
          ref={webRef}
          source={{ uri: 'https://www.tiktok.com/' }}
          userAgent={DESKTOP_UA}
          contentMode="desktop"
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          onMessage={onMessage}
          onLoadEnd={() => { if (loadResolver.current) { loadResolver.current(); loadResolver.current = null; } }}
          setSupportMultipleWindows={false}
        />
      </View>

      {screen === 'browser' && (
        <View style={styles.footer}>
          {!!status && <Text style={styles.warn}>{status}</Text>}
          <Pressable style={[styles.btnPrimary, loading && { opacity: 0.6 }]} onPress={loadFavorites} disabled={loading}>
            {loading
              ? <View style={styles.row}><ActivityIndicator color="#fff" /><Text style={styles.btnPrimaryText}>  Loading… {loadCount} found</Text></View>
              : <Text style={styles.btnPrimaryText}>Load my favorites</Text>}
          </Pressable>
        </View>
      )}

      {screen === 'list' && (
        <>
          <View style={styles.tools}>
            <TextInput
              style={styles.input}
              placeholder="Search creator or caption"
              placeholderTextColor="#8a8a85"
              value={query}
              onChangeText={setQuery}
            />
            <View style={[styles.row, { justifyContent: 'space-between', marginTop: 8 }]}>
              <Pressable style={styles.chip} onPress={() => setNewestFirst((v) => !v)}>
                <Text style={styles.chipText}>{newestFirst ? 'Newest' : 'Oldest'}</Text>
              </Pressable>
              <Text style={styles.sub}>{shown.length} shown</Text>
              <Pressable style={styles.chip} onPress={toggleAllShown}>
                <Text style={styles.chipText}>{allShownSelected ? 'Clear shown' : 'Select all shown'}</Text>
              </Pressable>
            </View>
          </View>

          <FlatList
            style={{ flex: 1 }}
            data={shown}
            keyExtractor={(v) => v.url}
            numColumns={2}
            columnWrapperStyle={{ gap: 8, paddingHorizontal: 14 }}
            contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
            ListEmptyComponent={<Text style={[styles.sub, { padding: 16 }]}>No videos match. Try another search.</Text>}
            renderItem={({ item }) => {
              const on = selected.has(item.url);
              return (
                <Pressable style={[styles.tile, on && styles.tileOn]} onPress={() => toggle(item.url)}>
                  {!!item.thumb && <Image source={{ uri: item.thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
                  <View style={styles.tileText}>
                    <Text style={styles.tileWho} numberOfLines={1}>{item.creator || 'Video'}</Text>
                    {!!item.caption && <Text style={styles.tileCap} numberOfLines={1}>{item.caption}</Text>}
                  </View>
                  <View style={[styles.check, on && styles.checkOn]}>
                    {on && <Text style={styles.checkMark}>{'\u2713'}</Text>}
                  </View>
                </Pressable>
              );
            }}
          />

          <View style={styles.footer}>
            {!!status && <Text style={status.startsWith('Done') || status.startsWith('Stopped') ? styles.ok : styles.warn}>{status}</Text>}
            {!!lastFailure && !running && <Text style={styles.sub}>Last issue: {lastFailure}</Text>}
            {running ? (
              <View>
                <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 6 }]}>
                  <Text style={styles.bold}>Removing {progress.done} of {progress.total}…</Text>
                  <Pressable style={styles.chip} onPress={() => { stopRef.current = true; }}>
                    <Text style={styles.chipText}>Stop</Text>
                  </Pressable>
                </View>
                <View style={styles.barBg}>
                  <View style={[styles.barFill, { width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }]} />
                </View>
              </View>
            ) : (
              <>
                <View style={[styles.row, { justifyContent: 'space-between', marginBottom: 10 }]}>
                  <View style={styles.row}>
                    <Switch value={backup} onValueChange={setBackup} />
                    <Text style={[styles.sub, { marginLeft: 6 }]}>Save backup list</Text>
                  </View>
                  <View style={styles.row}>
                    {SPEEDS.map((s) => (
                      <Pressable key={s.key} style={[styles.chip, speed === s.key && styles.chipOn, { marginLeft: 4 }]} onPress={() => setSpeed(s.key)}>
                        <Text style={[styles.chipText, speed === s.key && styles.chipTextOn]}>{s.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
                <Pressable style={styles.btnPrimary} onPress={confirmRemove}>
                  <Text style={styles.btnPrimaryText}>{selected.size ? `Remove ${selected.size} selected` : 'Remove selected'}</Text>
                </Pressable>
              </>
            )}
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const INK = '#1c1c1a';
const MUTED = '#6b6b66';
const LINE = '#e3e1da';
const ACCENT = '#2f6fed';

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fbfaf7', paddingTop: Platform.OS === 'android' ? 28 : 0 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: LINE },
  title: { fontSize: 17, fontWeight: '600', color: INK },
  sub: { fontSize: 12, color: MUTED },
  row: { flexDirection: 'row', alignItems: 'center' },
  bold: { fontSize: 13, fontWeight: '600', color: INK },
  webFull: { flex: 1 },
  webPreview: { height: 170, borderBottomWidth: 0.5, borderBottomColor: LINE },
  webHidden: { height: 0, overflow: 'hidden' },
  footer: { padding: 14, borderTopWidth: 0.5, borderTopColor: LINE, backgroundColor: '#fbfaf7' },
  btnPrimary: { backgroundColor: INK, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  btnPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  btnGhost: { borderWidth: 0.5, borderColor: '#bdbab0', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  btnGhostText: { fontSize: 12, color: INK },
  tools: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8 },
  input: { borderWidth: 0.5, borderColor: '#bdbab0', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, color: INK, backgroundColor: '#fff' },
  chip: { borderWidth: 0.5, borderColor: '#bdbab0', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 },
  chipOn: { backgroundColor: INK, borderColor: INK },
  chipText: { fontSize: 12, color: INK },
  chipTextOn: { color: '#fff' },
  tile: { flex: 1, aspectRatio: 3 / 4, borderRadius: 10, backgroundColor: '#ecebe4', overflow: 'hidden', justifyContent: 'flex-end', borderWidth: 0.5, borderColor: LINE },
  tileOn: { borderWidth: 2, borderColor: ACCENT },
  tileText: { backgroundColor: 'rgba(255,255,255,0.88)', paddingHorizontal: 8, paddingVertical: 5 },
  tileWho: { fontSize: 12, fontWeight: '600', color: INK },
  tileCap: { fontSize: 11, color: MUTED },
  check: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#9a9890', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  checkMark: { color: '#fff', fontSize: 13, fontWeight: '700' },
  barBg: { height: 6, backgroundColor: '#ecebe4', borderRadius: 3, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: ACCENT },
  warn: { fontSize: 13, color: '#9a5b00', marginBottom: 8 },
  ok: { fontSize: 13, color: '#1f7a45', marginBottom: 8 },
});
