// Coerência do app Android: APK publicado × página de download × assetlinks × projeto.
//   node --test tests/apk.test.mjs
// Com ANDROID_HOME (build-tools 36.0.0) também confere assinatura e manifesto do APK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ler = (p) => readFileSync(join(RAIZ, p), 'utf8');
const APK = join(RAIZ, 'downloads', 'portugues-em-questoes.apk');
const gradle = ler('android/app/build.gradle');
const PACOTE = gradle.match(/applicationId '([^']+)'/)[1];
const VERSAO = gradle.match(/versionName '([^']+)'/)[1];
const assetlinks = JSON.parse(ler('.well-known/assetlinks.json'));
const FINGER = assetlinks[0].target.sha256_cert_fingerprints[0];
const BT = process.env.ANDROID_HOME && join(process.env.ANDROID_HOME, 'build-tools', '36.0.0');
const temSdk = BT && existsSync(join(BT, 'apksigner'));

test('assetlinks.json: formato válido, pacote do projeto e fingerprint SHA-256', () => {
  assert.equal(assetlinks.length, 1);
  assert.deepEqual(assetlinks[0].relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(assetlinks[0].target.namespace, 'android_app');
  assert.equal(assetlinks[0].target.package_name, PACOTE);
  assert.match(FINGER, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});

test('APK publicado existe, tem tamanho razoável e é um ZIP', () => {
  assert.ok(existsSync(APK));
  const n = statSync(APK).size;
  assert.ok(n > 200_000 && n < 10_000_000, 'tamanho ' + n);
  assert.equal(readFileSync(APK).subarray(0, 2).toString(), 'PK');
});

test('instalar.html: link, versão, tamanho e SHA-256 batem com o APK publicado', () => {
  const html = ler('instalar.html');
  const sha = createHash('sha256').update(readFileSync(APK)).digest('hex');
  assert.match(html, /href="\/downloads\/portugues-em-questoes\.apk"/);
  assert.ok(html.includes(sha), 'SHA-256 da página desatualizado: ' + sha);
  assert.ok(html.includes(`<b id="apk-versao">${VERSAO}</b>`), 'versão da página ≠ build.gradle');
  const mb = (statSync(APK).size / 1048576).toFixed(1).replace('.', ',');
  assert.ok(html.includes(`<span id="apk-tamanho">${mb} MB</span>`), 'tamanho da página ≠ ' + mb + ' MB');
  assert.ok(html.includes(FINGER), 'fingerprint do certificado na página');
  assert.match(html, /Baixar app Android <span class="sr"> · <\/span><span class="apk-det"><span id="apk-tamanho">[\d,]+ MB<\/span> · Android 7\.0\+<\/span>/);
});

test('nenhuma chave ou senha versionada; .gitignore protege', () => {
  const rastreados = execFileSync('git', ['ls-files'], { cwd: RAIZ, encoding: 'utf8' }).split('\n');
  assert.deepEqual(rastreados.filter((f) => /\.(keystore|jks|p12)$|keystore\.properties$/i.test(f)), []);
  const gi = ler('.gitignore');
  for (const p of ['*.keystore', '*.jks', 'keystore.properties']) assert.ok(gi.includes(p), p);
  assert.ok(!/storePassword\s+['"]/.test(gradle), 'senha não pode estar no build.gradle');
});

test('PWA intacto: manifest id/start_url/scope e vercel.json só com cabeçalhos', () => {
  const m = JSON.parse(ler('manifest.json'));
  assert.equal(m.id, '/quiz.html');
  assert.equal(m.start_url, '/quiz.html');
  assert.equal(m.scope, '/');
  const v = JSON.parse(ler('vercel.json'));
  assert.deepEqual(Object.keys(v), ['headers']);
  const apk = v.headers.find((h) => h.source.startsWith('/downloads/'));
  assert.equal(apk.headers.find((h) => h.key === 'Content-Type').value, 'application/vnd.android.package-archive');
});

test('projeto TWA: URL inicial, host e cores navy', () => {
  const strings = ler('android/app/src/main/res/values/strings.xml');
  assert.match(strings, /<string name="app_name">Português em Questões<\/string>/);
  assert.match(strings, /launch_url" translatable="false">https:\/\/portugues-em-questoes-site\.vercel\.app\/quiz\.html</);
  assert.match(ler('android/app/src/main/res/values/colors.xml'), /#061A33/);
});

test('APK assinado com a chave do assetlinks (apksigner)', { skip: !temSdk && 'sem ANDROID_HOME/build-tools 36.0.0' }, () => {
  const out = execFileSync(join(BT, 'apksigner'), ['verify', '--verbose', '--print-certs', APK], { encoding: 'utf8' });
  assert.match(out, /^Verifies/m);
  assert.match(out, /v2 scheme \(APK Signature Scheme v2\): true/);
  const cert = out.match(/Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})/)[1];
  assert.equal(cert.toUpperCase().match(/../g).join(':'), FINGER);
  assert.doesNotMatch(out, /CN=Android Debug/);
});

test('APK: pacote, versão, SDKs, rótulo, ícone adaptativo, URL e não-debuggable (aapt2)', { skip: !temSdk && 'sem ANDROID_HOME' }, () => {
  const b = execFileSync(join(BT, 'aapt2'), ['dump', 'badging', APK], { encoding: 'utf8' });
  assert.match(b, new RegExp(`package: name='${PACOTE.replace(/\./g, '\\.')}' versionCode='\\d+' versionName='${VERSAO}'`));
  assert.match(b, /minSdkVersion:'24'/);
  assert.match(b, /targetSdkVersion:'36'/);
  assert.match(b, /application-label-pt-BR:'Português em Questões'/);
  assert.match(b, /launchable-activity: name='com\.google\.androidbrowserhelper\.trusted\.LauncherActivity'/);
  assert.doesNotMatch(b, /application-debuggable/);
  const icone = b.match(/application-icon-65534:'([^']+)'/)[1];
  const xml = execFileSync(join(BT, 'aapt2'), ['dump', 'xmltree', '--file', icone, APK], { encoding: 'utf8' });
  assert.match(xml, /adaptive-icon/);
  assert.match(xml, /foreground/);
  const res = execFileSync(join(BT, 'aapt2'), ['dump', 'resources', APK], { encoding: 'utf8' });
  assert.match(res, /"https:\/\/portugues-em-questoes-site\.vercel\.app\/quiz\.html"/);
  assert.match(res, /namespace\\?": \\?"web\\?", \\?"site\\?": \\?"https:\/\/portugues-em-questoes-site\.vercel\.app/);
});

test('superfícies públicas sem "Play Store" (copy premium; doc interna pode explicar)', () => {
  const publicos = execFileSync('git', ['ls-files', '*.html', 'manifest.json', 'android/app/src/main/res/values/strings.xml'], { cwd: RAIZ, encoding: 'utf8' }).split('\n').filter(Boolean);
  const achados = publicos.filter((f) => /play\s*store|fora da loja/i.test(ler(f)));
  assert.deepEqual(achados, []);
});
