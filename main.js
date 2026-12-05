const { app, BrowserWindow, ipcMain, shell } = require('electron');
const os = require('os'), { spawn } = require('child_process');
const pkg = require('./package.json');
const path = require('path'), fs = require('fs');
const F = k => path.join(app.getPath('userData'), k + '.json');
const load = k => { try { return JSON.parse(fs.readFileSync(F(k), 'utf8')); } catch (e) { return null; } };
ipcMain.handle('get', (_, k) => load(k));
ipcMain.handle('set', (_, k, v) => { fs.writeFileSync(F(k), JSON.stringify(v)); return true; });

async function post(url, opt) {
  const r = await fetch(url, opt);
  if (!r.ok) { let b = ''; try { const j = await r.json(); b = (j.error && j.error.message) || JSON.stringify(j); } catch (x) {}
    const e = new Error('HTTP ' + r.status + (b ? ': ' + String(b).slice(0, 200) : '')); e.status = r.status; e.retry = parseFloat(r.headers.get('retry-after')) || 0; throw e; }
  return r.json();
}
// IA de texto: Groq primeiro, Gemini como reserva. Em 429 passa logo ao seguinte.
ipcMain.handle('ai', async (_, prompt, o = {}) => {
  const s = load('settings') || {}, tries = [], quick = !!o.quick;
  const gm = s.groqModel || 'openai/gpt-oss-120b';
  if (s.groq) tries.push(async () => (await post('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.groq },
    body: JSON.stringify({ model: gm, temperature: quick ? 0.1 : 0.7,
      ...(quick ? { response_format: { type: 'json_object' } } : {}),   // respostas longas sem modo JSON (falhava com 400 quando o JSON ficava cortado)
      ...(/gpt-oss/.test(gm) ? { reasoning_effort: 'low' } : {}),
      messages: [{ role: 'user', content: prompt }] })
  })).choices[0].message.content);
  if (s.gemini) tries.push(async () => (await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${s.geminiModel || 'gemini-2.5-flash'}:generateContent?key=${s.gemini}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: quick ? 0.1 : 0.7 } })
  })).candidates[0].content.parts[0].text);
  let err = 'Sem chaves de IA configuradas (botão ⚙).';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (const t of tries) for (let a = 0; a < 3; a++) {
    try { return { ok: true, text: await t() }; }
    catch (e) {
      err = String(e.message || e);
      if (e.status === 429) {            // limite de pedidos: espera e tenta de novo; no fim passa ao outro serviço
        if (a < 2) { await sleep(Math.min(Math.max((e.retry || 6) * 1000, 3000), 20000)); continue; }
        break;
      }
      await sleep(800);
    }
  }
  return { ok: false, err };
});

// Ditado por voz: Whisper do Groq (a chave fica no PC do anfitrião)
ipcMain.handle('stt', async (_, buf) => {
  const s = load('settings') || {};
  if (!s.groq) return { ok: false, err: 'o anfitrião não tem chave Groq' };
  try {
    const fd = new FormData();
    fd.append('file', new Blob([Buffer.from(buf)], { type: 'audio/webm' }), 'a.webm');
    fd.append('model', s.sttModel || 'whisper-large-v3-turbo');
    fd.append('temperature', '0');
    fd.append('prompt', 'Resposta curta num jogo de perguntas, em português ou inglês.');
    const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + s.groq }, body: fd });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return { ok: true, text: (await r.json()).text || '' };
  } catch (e) { return { ok: false, err: String(e.message || e) }; }
});

// Vozes online do Microsoft Edge (biblioteca não oficial msedge-tts). Devolve áudio webm/opus.
ipcMain.handle('tts', async (_, text, voice) => {
  try {
    const lib = require('msedge-tts'), Tts = lib.MsEdgeTTS;
    const FMT = (lib.OUTPUT_FORMAT || Tts.OUTPUT_FORMATS).WEBM_24KHZ_16BIT_MONO_OPUS;
    const t = new Tts();
    await t.setMetadata(String(voice), FMT);
    const esc = String(text).slice(0, 400).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
    const r = await t.toStream(esc);              // versões novas devolvem { audioStream }
    const st = r.audioStream || r, chunks = [];
    await new Promise((res, rej) => {
      st.on('data', d => chunks.push(Buffer.from(d)));
      st.on('close', res); st.on('end', res); st.on('error', rej);
      setTimeout(() => rej(new Error('tempo esgotado')), 15000);
    });
    try { t.close && t.close(); } catch (e) {}
    const buf = Buffer.concat(chunks);
    if (!buf.length) throw new Error('sem áudio');
    return { ok: true, buf };
  } catch (e) { return { ok: false, err: String(e.message || e) }; }
});

// ---------- Atualizações via GitHub Releases ----------
const vnum = v => String(v).replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
const isNewer = (a, b) => { const x = vnum(a), y = vnum(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };
const okUrl = u => /^https:\/\/(github\.com|api\.github\.com)\//.test(String(u || ''));

ipcMain.handle('upd:check', async () => {
  const repo = pkg.updateRepo;
  if (!repo || /SEU_USUARIO/.test(repo)) return { ok: false, off: true };
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { 'User-Agent': 'TugaFeud', Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(), latest = String(j.tag_name || '').replace(/^v/i, '');
    const a = (j.assets || []).find(x => /\.exe$/i.test(x.name));
    return { ok: true, current: app.getVersion(), latest, newer: isNewer(latest, app.getVersion()), url: j.html_url,
      asset: a ? { name: a.name, url: a.browser_download_url } : null };
  } catch (e) { return { ok: false, err: String(e.message || e) }; }
});

ipcMain.handle('upd:install', async (_, info) => {
  try {
    if (!info || !okUrl(info.url)) throw new Error('endereço inválido');
    const asset = info.asset;
    if (!app.isPackaged || !asset || !okUrl(asset.url)) { shell.openExternal(info.url); return { ok: true, mode: 'browser' }; }
    const dir = process.env.PORTABLE_EXECUTABLE_DIR;
    const target = process.env.PORTABLE_EXECUTABLE_FILE || (dir && fs.existsSync(path.join(dir, 'TugaFeud.exe')) ? path.join(dir, 'TugaFeud.exe') : '');
    const r = await fetch(asset.url, { headers: { 'User-Agent': 'TugaFeud' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 5e6 || buf.slice(0, 2).toString() !== 'MZ') throw new Error('o ficheiro descarregado não parece um .exe válido');
    const manual = () => { const f = path.join(app.getPath('downloads'), asset.name); fs.writeFileSync(f, buf); shell.showItemInFolder(f); return { ok: true, mode: 'manual', file: f }; };
    if (!target) return manual();
    const tmp = target + '.novo';
    try { fs.writeFileSync(tmp, buf); } catch (e) { return manual(); }   // sem permissão na pasta
    const cmd = path.join(os.tmpdir(), 'tugafeud-update.cmd');
    fs.writeFileSync(cmd, ['@echo off', 'setlocal enabledelayedexpansion', 'set N=0', ':t', 'timeout /t 2 /nobreak >nul',
      'move /y "%~1" "%~2" >nul 2>nul', 'if errorlevel 1 (', '  set /a N+=1', '  if !N! lss 30 goto t', '  exit /b 1', ')',
      'start "" "%~2"', '(goto) 2>nul & del "%~f0"', ''].join('\r\n'));
    spawn('cmd.exe', ['/d', '/s', '/c', `""${cmd}" "${tmp}" "${target}""`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
    setTimeout(() => app.quit(), 600);
    return { ok: true, mode: 'auto' };
  } catch (e) { return { ok: false, err: String(e.message || e) }; }
});

app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 1200, height: 860, autoHideMenuBar: true, backgroundColor: '#06196b', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true } });
  w.loadFile('index.html');
});
app.on('window-all-closed', () => app.quit());
