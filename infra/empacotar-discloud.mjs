#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const API = path.join(ROOT, 'api-core');
const WORKER = path.join(ROOT, 'repo-comp-distribuida');
const WEB = path.join(ROOT, 'repo-dev-mobile', 'www');
const VISION = path.join(ROOT, 'repo-processamento-imagem');

const problems = [];
const warn = msg => console.log(`   ! ${msg}`);
const fail = msg => problems.push(msg);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}
function writeZip(outFile, entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { name, data, mtime } of entries) {
    const nameBuf = Buffer.from(name.replace(/\\/g, '/'), 'utf8');
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data);
    const { time, date } = dosTime(mtime);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, body);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(useDeflate ? 8 : 0, 10);
    cen.writeUInt16LE(time, 12);
    cen.writeUInt16LE(date, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const cenBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cenBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(outFile, Buffer.concat([...chunks, cenBuf, end]));
}

function collect(dir, skip = new Set()) {
  const out = [];
  (function walk(d, rel) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (skip.has(ent.name) || skip.has(r)) continue;
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full, r);
      else if (ent.isFile()) out.push({ name: r, data: fs.readFileSync(full), mtime: fs.statSync(full).mtime });
    }
  })(dir, '');
  return out;
}

function readEnv(file) {
  if (!fs.existsSync(file)) return null;
  const env = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

function checkConfig(file, label) {
  if (!fs.existsSync(file)) return fail(`${label}: falta o discloud.config`);
  const cfg = fs.readFileSync(file, 'utf8');
  if (cfg.includes('SEU-SUBDOMINIO')) fail(`${label}: troque ID=SEU-SUBDOMINIO no discloud.config pelo subdomínio que você registrou`);
}

fs.mkdirSync(DIST, { recursive: true });

console.log('== magic-api.zip (API + site)');
checkConfig(path.join(API, 'discloud.config'), 'API');
const apiEnv = readEnv(path.join(API, '.env'));
if (!apiEnv) fail('API: falta api-core/.env (copie o .env.example e preencha)');
else {
  if (apiEnv.PORT !== '8080') fail('API: no api-core/.env, PORT tem que ser 8080 pra Discloud');
  for (const k of ['DATABASE_URL', 'RABBITMQ_URL', 'JWT_SECRET']) {
    if (!apiEnv[k] || apiEnv[k].includes('<')) fail(`API: preencha ${k} no api-core/.env`);
  }
  for (const k of ['BREVO_API_KEY', 'MAIL_FROM']) {
    if (!apiEnv[k] || apiEnv[k].includes('<')) warn(`API: sem ${k} no api-core/.env: o "esqueci minha senha" não manda e-mail`);
  }
}
if (fs.existsSync(path.join(WEB, 'index.html'))) {
  const pub = path.join(API, 'public');
  fs.rmSync(pub, { recursive: true, force: true });
  fs.cpSync(WEB, pub, { recursive: true });
  console.log('   site: copiei repo-dev-mobile/www -> api-core/public');
} else {
  warn('sem site: não achei repo-dev-mobile/www/index.html (rode "npm run build" no repo-dev-mobile). A API sobe mesmo assim.');
}
fs.copyFileSync(path.join(ROOT, 'infra', 'schema.sql'), path.join(API, 'schema.sql'));
const apiFiles = collect(API, new Set(['node_modules', '.git', '.gitignore', 'npm-debug.log']));
if (!problems.length) {
  writeZip(path.join(DIST, 'magic-api.zip'), apiFiles);
  console.log(`   ok: dist/magic-api.zip (${apiFiles.length} arquivos)`);
}

console.log('== magic-worker.zip (worker Java)');
const before = problems.length;
checkConfig(path.join(WORKER, 'discloud.config'), 'Worker');
const jar = path.join(WORKER, 'target', 'app.jar');
if (!fs.existsSync(jar)) fail('Worker: falta target/app.jar (rode "mvn -q package" no repo-comp-distribuida)');
const wEnv = readEnv(path.join(WORKER, '.env'));
if (!wEnv) fail('Worker: falta repo-comp-distribuida/.env');
else {
  for (const k of ['RABBITMQ_URL', 'DATABASE_URL', 'AI_API_KEY']) {
    if (!wEnv[k] || wEnv[k].includes('<')) fail(`Worker: preencha ${k} no repo-comp-distribuida/.env`);
  }
  if (apiEnv && wEnv.RABBITMQ_URL && apiEnv.RABBITMQ_URL && wEnv.RABBITMQ_URL !== apiEnv.RABBITMQ_URL) {
    fail('RABBITMQ_URL diferente na API e no worker: tem que ser a mesma');
  }
  if (apiEnv && wEnv.DATABASE_URL && apiEnv.DATABASE_URL && wEnv.DATABASE_URL !== apiEnv.DATABASE_URL) {
    fail('DATABASE_URL diferente na API e no worker: o worker lê as fotos que a API grava, tem que ser o mesmo banco');
  }
}
if (problems.length === before) {
  const files = [jar, path.join(WORKER, '.env'), path.join(WORKER, 'discloud.config')].map(f => ({
    name: path.basename(f), data: fs.readFileSync(f), mtime: fs.statSync(f).mtime,
  }));
  writeZip(path.join(DIST, 'magic-worker.zip'), files);
  console.log(`   ok: dist/magic-worker.zip (${(fs.statSync(path.join(DIST, 'magic-worker.zip')).size / 1048576).toFixed(1)} MB)`);
}

console.log('== magic-visao.zip (pré-processamento YOLO/OpenCV, opcional)');
if (fs.existsSync(path.join(VISION, 'servidor_visao.py'))) {
  const vBefore = problems.length;
  checkConfig(path.join(VISION, 'discloud.config'), 'Visão');
  let files = [];
  if (problems.length === vBefore) {
    const keep = ['servidor_visao.py', 'discloud.config', 'requirements.txt', 'scr', 'models'];
    files = collect(VISION, new Set(['__pycache__', '.git', '.venv', 'dataset', 'resultados', 'runs', 'notebooks', 'amostras', 'tests', 'utils']))
      .filter(f => keep.some(k => f.name === k || f.name.startsWith(k + '/')));
    const vEnv = readEnv(path.join(VISION, '.env'));
    if (!vEnv || !vEnv.VISION_TOKEN || vEnv.VISION_TOKEN.includes('<')) {
      fail('Visão: preencha VISION_TOKEN em repo-processamento-imagem/.env (sem token o serviço fica aberto pra qualquer um)');
    } else if (wEnv && wEnv.VISION_TOKEN !== vEnv.VISION_TOKEN) {
      fail('VISION_TOKEN diferente entre o worker e a visão: o worker seria recusado (401)');
    } else {
      const slim = `PORT=8080\nVISION_TOKEN=${vEnv.VISION_TOKEN}\n`;
      files.push({ name: '.env', data: Buffer.from(slim), mtime: new Date() });
    }
  }
  if (problems.length === vBefore) {
    writeZip(path.join(DIST, 'magic-visao.zip'), files);
    const temYolo = files.some(f => f.name === 'models/card_detector.onnx');
    console.log(`   ok: dist/magic-visao.zip (${files.length} arquivos, YOLO ${temYolo ? 'incluído' : 'ausente: só detector clássico'})`);
    if (wEnv && !wEnv.VISION_URL) warn('o worker não tem VISION_URL no .env: ele não vai usar o serviço de visão');
  }
} else {
  warn('repo-processamento-imagem sem servidor_visao.py: pulando');
}

if (problems.length) {
  console.log('\n== Falta arrumar:');
  for (const p of problems) console.log(`   - ${p}`);
  process.exit(1);
}
console.log('\n== Pronto. Suba os .zip da pasta dist/ na Discloud (painel > Add app, ou o comando .upload no bot).');
console.log('   Os .zip levam os .env com as chaves: não mande pra ninguém e não commite a pasta dist/.');
