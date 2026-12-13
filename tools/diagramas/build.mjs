/**
 * Gera os cinco diagramas técnicos do SITRAC (docs/diagramas/*.html e *.svg).
 *
 * Seguem a gramática do skill "diagram-design" (conectores ortogonais, máscaras nos rótulos, grade de 4 px,
 * no máximo 9 nós e 12 setas, 1–2 elementos de destaque), com as cores e fontes do próprio SITRAC
 * (web/src/styles/tokens.css). O HTML é a fonte; o .svg é o mesmo desenho, solto, para embutir em Markdown.
 *
 * Uso:  npm run docs:diagramas
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'diagramas');

/* ------------------------------------------------------------------ pele (tokens do SITRAC) */
const C = {
  paper: '#f1f6f5', // --bg
  ink: '#0f2f2c', // --ink
  muted: '#3d5955', // --ink-2
  soft: '#587571', // --ink-3
  accent: '#0f766e', // --brand
  link: '#1a56db', // --focus (chamadas HTTP/SOAP)
  white: '#ffffff',
};
const rgba = (hex, a) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};
const INK = (a) => rgba(C.ink, a);
const ACC = (a) => rgba(C.accent, a);
const SANS = "'Fira Sans', system-ui, 'Segoe UI', sans-serif";
const MONO = "'Fira Code', ui-monospace, Consolas, monospace";

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const up4 = (n) => Math.ceil(n / 4) * 4;

/* ------------------------------------------------------------------ primitivas */
const text = (x, y, s, { size = 9, weight, fill = C.muted, font = MONO, anchor = 'middle', ls } = {}) =>
  `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}"${weight ? ` font-weight="${weight}"` : ''} font-family="${font}" text-anchor="${anchor}"${ls ? ` letter-spacing="${ls}"` : ''}>${esc(s)}</text>`;

const labelW = (s) => up4(s.length * 5.44 + 8);
/** Rótulo de seta: máscara opaca + texto. (cx, cy) é o centro da máscara; 12 px de altura. */
const label = (cx, cy, s, fill = C.soft, mask = C.paper) => {
  const w = labelW(s);
  return `<rect x="${cx - w / 2}" y="${cy - 6}" width="${w}" height="12" rx="2" fill="${mask}"/>` + text(cx, cy + 3, s, { size: 8, fill, ls: '0.06em' });
};
/** Rótulo sobre um trecho horizontal (6 px de folga acima do traço). */
const labelAbove = (cx, lineY, s, fill) => label(cx, lineY - 12, s, fill);
/** Rótulo ao lado de um trecho vertical (8 px de folga). */
const labelSide = (x, cy, s, side = 'right', fill) => {
  const w = labelW(s);
  return label(side === 'right' ? x + 8 + w / 2 : x - 8 - w / 2, cy, s, fill);
};

const STROKES = { muted: [C.muted, 'arrow'], accent: [C.accent, 'arrow-accent'], link: [C.link, 'arrow-link'] };
/** Conector ortogonal com cantos de 8 px. Dois pontos alinhados viram uma linha reta. */
function edge(pts, { kind = 'muted', dashed = false, width = 1.2 } = {}) {
  const [stroke, marker] = STROKES[kind];
  const dash = dashed ? ' stroke-dasharray="5,4"' : '';
  if (pts.length === 2) {
    const [[x1, y1], [x2, y2]] = pts;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}"${dash} marker-end="url(#${marker})"/>`;
  }
  const r = 8;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const last = i === pts.length - 1;
    const [x2, y2] = last ? [x1, y1] : pts[i + 1];
    const sx = Math.sign(x1 - x0);
    const sy = Math.sign(y1 - y0);
    const ex = last ? 0 : Math.sign(x2 - x1);
    const ey = last ? 0 : Math.sign(y2 - y1);
    const cut = last ? 0 : r;
    d += y0 === y1 ? ` H${x1 - sx * cut}` : ` V${y1 - sy * cut}`;
    if (!last) d += ` Q${x1},${y1} ${x1 + ex * r},${y1 + ey * r}`;
  }
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}"${dash} marker-end="url(#${marker})"/>`;
}

const KINDS = {
  focal: { fill: ACC(0.08), stroke: C.accent, tag: C.accent, tagStroke: ACC(0.5) },
  backend: { fill: C.white, stroke: C.ink, tag: C.muted, tagStroke: INK(0.3) },
  store: { fill: INK(0.05), stroke: C.muted, tag: C.muted, tagStroke: INK(0.3) },
  external: { fill: INK(0.03), stroke: INK(0.3), tag: C.muted, tagStroke: INK(0.3) },
  input: { fill: rgba(C.muted, 0.1), stroke: C.soft, tag: C.soft, tagStroke: rgba(C.soft, 0.4) },
  optional: { fill: INK(0.02), stroke: INK(0.2), dash: '4,3', tag: C.soft, tagStroke: INK(0.2) },
  security: { fill: ACC(0.05), stroke: ACC(0.5), dash: '4,4', tag: C.accent, tagStroke: ACC(0.4) },
};

/** Caixa de nó: máscara opaca, caixa, etiqueta de tipo, nome (sans) e até 2 linhas técnicas (mono). */
function node({ x, y, w, h = 72, kind = 'backend', tag, name, sub = [], pill = false }) {
  const k = KINDS[kind];
  const rx = pill ? h / 2 : 6;
  const dash = k.dash ? ` stroke-dasharray="${k.dash}"` : '';
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${C.paper}"/>`;
  s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${k.fill}" stroke="${k.stroke}" stroke-width="1"${dash}/>`;
  const cx = x + w / 2;
  let base;
  if (tag && !pill) {
    const tw = up4(tag.length * 5 + 12);
    s += `<rect x="${x + 8}" y="${y + 6}" width="${tw}" height="12" rx="2" fill="transparent" stroke="${k.tagStroke}" stroke-width="0.8"/>`;
    s += text(x + 8 + tw / 2, y + 15, tag, { size: 7, fill: k.tag, ls: '0.08em' });
    base = y + 36;
  } else base = pill ? y + (sub.length ? 22 : 28) : y + 26;
  s += text(cx, base, name, { size: 12, weight: 600, fill: C.ink, font: SANS });
  sub.forEach((t, i) => (s += text(cx, base + (pill ? 14 : tag ? 14 : 15) + i * 12, t, { size: 9, fill: C.muted })));
  return s;
}

/** Losango de decisão, com até 2 linhas dentro. */
function diamond({ cx, y, w = 240, h = 112, lines }) {
  const cy = y + h / 2;
  const pts = `${cx},${y} ${cx + w / 2},${cy} ${cx},${y + h} ${cx - w / 2},${cy}`;
  let s = `<polygon points="${pts}" fill="${C.paper}"/>`;
  s += `<polygon points="${pts}" fill="${C.white}" stroke="${C.ink}" stroke-width="1" stroke-linejoin="round"/>`;
  lines.forEach((t, i) => (s += text(cx, cy + (i - (lines.length - 1) / 2) * 15 + 4, t, { size: 12, weight: 600, fill: C.ink, font: SANS })));
  return s;
}

function zone(x, y, w, h, title) {
  const lw = up4(title.length * 5.4 + 12);
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${INK(0.02)}" stroke="${INK(0.18)}" stroke-width="0.8"/>` +
    `<rect x="${x + 12}" y="${y + 4}" width="${lw}" height="12" rx="2" fill="${C.paper}"/>` +
    text(x + 12 + lw / 2, y + 13, title, { size: 7, fill: C.soft, ls: '0.14em' })
  );
}

/** Faixa de legenda no rodapé. Itens: { x, swatch, text }. */
function legend(y, W, items) {
  let s = `<line x1="32" y1="${y - 8}" x2="${W - 32}" y2="${y - 8}" stroke="${INK(0.12)}" stroke-width="0.8"/>`;
  s += text(32, y + 8, 'LEGENDA', { size: 8, fill: C.muted, anchor: 'start', ls: '0.18em' });
  for (const it of items) {
    const ly = y + 28;
    if (it.swatch === 'focal') s += `<rect x="${it.x}" y="${ly - 8}" width="14" height="10" rx="2" fill="${ACC(0.08)}" stroke="${C.accent}" stroke-width="1"/>`;
    else if (it.swatch === 'security') s += `<rect x="${it.x}" y="${ly - 8}" width="14" height="10" rx="2" fill="${ACC(0.05)}" stroke="${ACC(0.5)}" stroke-width="1" stroke-dasharray="3,2"/>`;
    else if (it.swatch === 'store') s += `<rect x="${it.x}" y="${ly - 8}" width="14" height="10" rx="2" fill="${INK(0.05)}" stroke="${C.muted}" stroke-width="1"/>`;
    else if (it.swatch === 'decision') s += `<polygon points="${it.x + 7},${ly - 10} ${it.x + 15},${ly - 3} ${it.x + 7},${ly + 4} ${it.x - 1},${ly - 3}" fill="${C.white}" stroke="${C.ink}" stroke-width="1"/>`;
    else if (it.swatch === 'link') s += `<line x1="${it.x}" y1="${ly - 3}" x2="${it.x + 22}" y2="${ly - 3}" stroke="${C.link}" stroke-width="1.2" marker-end="url(#arrow-link)"/>`;
    else if (it.swatch === 'muted') s += `<line x1="${it.x}" y1="${ly - 3}" x2="${it.x + 22}" y2="${ly - 3}" stroke="${C.muted}" stroke-width="1.2" marker-end="url(#arrow)"/>`;
    else if (it.swatch === 'dashed') s += `<line x1="${it.x}" y1="${ly - 3}" x2="${it.x + 22}" y2="${ly - 3}" stroke="${C.muted}" stroke-width="1.2" stroke-dasharray="5,4" marker-end="url(#arrow)"/>`;
    s += text(it.x + (it.swatch === 'link' || it.swatch === 'muted' || it.swatch === 'dashed' ? 30 : 22), ly, it.text, { size: 9, fill: C.muted, font: SANS, anchor: 'start' });
  }
  return s;
}

/* ------------------------------------------------------------------ casca SVG / HTML */
const DEFS = `<defs>
    <marker id="arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${C.muted}"/></marker>
    <marker id="arrow-accent" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${C.accent}"/></marker>
    <marker id="arrow-link" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${C.link}"/></marker>
  </defs>`;

const svgRoot = ({ slug, title, desc, W, H, body, size = false }) =>
  `<svg viewBox="0 0 ${W} ${H}"${size ? ` width="${W}" height="${H}"` : ''} xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="${slug}-title ${slug}-desc">
  <title id="${slug}-title">${esc(title)}</title>
  <desc id="${slug}-desc">${esc(desc)}</desc>
  ${DEFS}
  <rect width="100%" height="100%" fill="${C.paper}"/>
${body}
</svg>`;

const htmlPage = ({ title, eyebrow, W, svg }) => `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)} · SITRAC</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --color-paper: ${C.paper};
      --color-ink: ${C.ink};
      --color-muted: ${C.muted};
      --font-sans: ${SANS};
      --font-mono: ${MONO};
    }
    body { font-family: var(--font-sans); background: var(--color-paper); color: var(--color-ink); min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 3rem 2rem; }
    .frame { max-width: ${W + 64}px; width: 100%; }
    /* O SVG mantém a largura legível (min-width = largura do viewBox); em tela estreita quem rola é só o diagrama. */
    .diagram-container { width: 100%; overflow-x: auto; }
    .eyebrow { font-family: var(--font-mono); font-size: 0.66rem; font-weight: 500; letter-spacing: 0.18em; text-transform: uppercase; color: var(--color-muted); margin-bottom: 0.5rem; }
    h1 { font-family: var(--font-sans); font-size: clamp(1.5rem, 2.4vw + 0.75rem, 2rem); font-weight: 600; letter-spacing: -0.01em; line-height: 1.15; color: var(--color-ink); margin-bottom: 1.5rem; }
    svg { width: 100%; min-width: ${W}px; display: block; }
    @media print { .diagram-container { overflow-x: visible; } svg { min-width: 0; } }
  </style>
</head>
<body>
  <div class="frame">
    <p class="eyebrow">${esc(eyebrow)}</p>
    <h1>${esc(title)}</h1>
    <div class="diagram-container">
${svg}
    </div>
  </div>
</body>
</html>
`;

const emit = (file, d) => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${file}.html`), htmlPage({ title: d.title, eyebrow: d.eyebrow, W: d.W, svg: svgRoot(d) }));
  writeFileSync(join(OUT, `${file}.svg`), `${svgRoot({ ...d, size: true })}\n`);
  console.log(`ok  ${file}  (${d.W}×${d.H})`);
};

/* ================================================================== 1. arquitetura */
function arquitetura() {
  const W = 984;
  const H = 520;
  const e = [];
  const n = [];
  n.push(zone(216, 96, 520, 336, 'SERVIDOR SITRAC'));
  // conectores
  e.push(edge([[144, 220], [240, 220]], { kind: 'link' }), labelAbove(180, 220, 'HTTPS'));
  e.push(edge([[480, 220], [568, 220]]), labelAbove(524, 220, 'ESCRITAS'));
  e.push(edge([[712, 220], [808, 220]], { kind: 'link' }), labelAbove(772, 220, 'SOAP'));
  e.push(edge([[300, 256], [300, 312]]), labelSide(300, 284, 'SESSÃO'));
  e.push(edge([[452, 256], [452, 312]]), labelSide(452, 284, 'LEITURAS'));
  e.push(edge([[512, 348], [600, 348], [600, 256]]), labelAbove(552, 348, 'SEM CÓPIA'));
  e.push(edge([[640, 184], [640, 76], [808, 76]], { dashed: true }), labelAbove(728, 76, 'SÓ DEV/TESTE'));
  // nós
  n.push(node({ x: 32, y: 184, w: 112, kind: 'input', tag: 'WEB', name: 'Navegador', sub: ['SPA React 19', 'só cookie opaco'] }));
  n.push(node({ x: 240, y: 184, w: 240, kind: 'backend', tag: 'API', name: 'Rotas /api', sub: ['Fastify 5 · CSRF · zod', 'exige sessão ativa'] }));
  n.push(node({ x: 568, y: 184, w: 144, kind: 'focal', tag: 'SOAP', name: 'Camada SOAP', sub: ['única porta ao RCC', 'timeouts · códigos'] }));
  n.push(node({ x: 240, y: 312, w: 120, kind: 'store', tag: 'MEM', name: 'Sessões', sub: ['senha cifrada', 'AES-256-GCM'] }));
  n.push(node({ x: 392, y: 312, w: 120, kind: 'store', tag: 'MEM', name: 'Cache', sub: ['referência 15 min', 'operacional 30 s'] }));
  n.push(node({ x: 808, y: 184, w: 144, kind: 'external', tag: 'EXT', name: 'RCC', sub: ['ws.coletas.online', 'fonte oficial'] }));
  n.push(node({ x: 808, y: 40, w: 144, kind: 'optional', tag: 'DEV', name: 'RCC simulado', sub: ['tools/mock-rcc', 'só dev e testes'] }));
  const body = [
    ...n.slice(0, 1),
    ...e,
    ...n.slice(1),
    legend(464, W, [
      { x: 32, swatch: 'focal', text: 'único acesso ao RCC' },
      { x: 232, swatch: 'link', text: 'HTTPS (navegador e SOAP)' },
      { x: 456, swatch: 'muted', text: 'chamada interna' },
      { x: 640, swatch: 'dashed', text: 'só em desenvolvimento e testes' },
    ]),
  ].join('\n');
  return {
    slug: 'arquitetura',
    title: 'Arquitetura do SITRAC',
    eyebrow: 'Arquitetura · SITRAC',
    desc: 'O navegador fala só com o servidor do SITRAC; o servidor guarda a sessão e o cache em memória e é o único que chama o RCC por SOAP.',
    W,
    H,
    body,
  };
}

/* ================================================================== 2. autenticação (sequência) */
function autenticacao() {
  const W = 960;
  const H = 944;
  const X = { n: 160, s: 480, r: 800 };
  // cor da moldura ALT (papel + 2% de tinta): as máscaras dos rótulos dentro dela têm de ser iguais, senão aparecem como retângulos claros
  const FRAME = '#ecf2f1';
  let mask = C.paper;
  const life = (x, y2) => `<line x1="${x}" y1="112" x2="${x}" y2="${y2}" stroke="${INK(0.22)}" stroke-width="1" stroke-dasharray="3,3"/>`;
  const call = (x1, x2, y, s, kind = 'link') => edge([[x1, y], [x2, y]], { kind }) + label((x1 + x2) / 2, y - 12, s, kind === 'link' ? C.link : C.accent, mask);
  const ret = (x1, x2, y, s) => edge([[x1, y], [x2, y]], { dashed: true }) + label((x1 + x2) / 2, y - 12, s, C.soft, mask);
  const self = (x, y, s) =>
    `<path d="M${x},${y} H${x + 24} Q${x + 32},${y} ${x + 32},${y + 8} V${y + 16} Q${x + 32},${y + 24} ${x + 24},${y + 24} H${x}" fill="none" stroke="${C.muted}" stroke-width="1.2" marker-end="url(#arrow)"/>` +
    `<rect x="${x + 44}" y="${y + 6}" width="${labelW(s)}" height="12" rx="2" fill="${mask}"/>` +
    text(x + 48, y + 15, s, { size: 8, fill: C.soft, anchor: 'start', ls: '0.06em' });

  const b = [];
  b.push(life(X.n, 848), life(X.s, 848), life(X.r, 848));
  // moldura ALT (primeiro as molduras, depois as setas)
  b.push(
    `<rect x="88" y="288" width="784" height="320" rx="4" fill="${INK(0.02)}" stroke="${INK(0.22)}" stroke-width="1"/>`,
    `<rect x="88" y="288" width="40" height="16" rx="2" fill="${C.paper}" stroke="${INK(0.22)}" stroke-width="1"/>`,
    text(108, 300, 'ALT', { size: 8, fill: C.muted, ls: '0.12em' }),
    text(100, 324, '[credenciais corretas]', { size: 8, fill: C.muted, anchor: 'start', ls: '0.04em' }),
    `<line x1="96" y1="480" x2="864" y2="480" stroke="${INK(0.2)}" stroke-width="1" stroke-dasharray="4,3"/>`,
    text(100, 504, '[credenciais recusadas]', { size: 8, fill: C.muted, anchor: 'start', ls: '0.04em' }),
  );
  b.push(call(X.n, X.s, 160, 'POST /API/SESSAO/ENTRAR'));
  b.push(self(X.s, 192, 'CONFERE ORIGEM E LIMITE DE TENTATIVAS'));
  b.push(call(X.s, X.r, 264, 'LISTACLASSIFICACAO · CONFERE O LOGIN'));
  mask = FRAME;
  b.push(ret(X.r, X.s, 352, 'CÓDIGO 00'));
  b.push(self(X.s, 376, 'CRIA A SESSÃO · SENHA CIFRADA (AES-256-GCM)'));
  b.push(call(X.s, X.n, 448, 'COOKIE HTTPONLY + TOKEN CSRF', 'accent'));
  b.push(ret(X.r, X.s, 536, 'LOGIN RECUSADO'));
  b.push(ret(X.s, X.n, 584, '401 · SEM DETALHES'));
  mask = C.paper;
  b.push(call(X.n, X.s, 656, 'PEDIDOS SEGUINTES · COOKIE (+ CSRF NAS ESCRITAS)'));
  b.push(call(X.s, X.r, 704, 'SOAP COM A SENHA DA SESSÃO'));
  b.push(call(X.n, X.s, 760, 'POST /API/SESSAO/SAIR'));
  b.push(self(X.s, 792, 'APAGA A SESSÃO E A SENHA · LIMPA O COOKIE'));
  // atores
  b.push(node({ x: 88, y: 48, w: 144, h: 64, kind: 'input', tag: 'WEB', name: 'Navegador', sub: ['SPA · cookie + CSRF'] }));
  b.push(node({ x: 408, y: 48, w: 144, h: 64, kind: 'focal', tag: 'API', name: 'Servidor SITRAC', sub: ['sessão em memória'] }));
  b.push(node({ x: 728, y: 48, w: 144, h: 64, kind: 'external', tag: 'EXT', name: 'RCC', sub: ['login a cada chamada'] }));
  b.push(
    legend(880, W, [
      { x: 32, swatch: 'link', text: 'chamada' },
      { x: 168, swatch: 'dashed', text: 'resposta' },
      { x: 304, swatch: 'focal', text: 'sessão criada' },
    ]),
  );
  return {
    slug: 'autenticacao',
    title: 'Fluxo de autenticação',
    eyebrow: 'Sequência · SITRAC',
    desc: 'A pessoa entra com o login do RCC; o servidor confere no RCC, cria a sessão com a senha cifrada, entrega um cookie httpOnly e um token CSRF, e apaga tudo ao sair.',
    W,
    H,
    body: b.join('\n'),
  };
}

/* ================================================================== fluxos verticais (3, 4 e 5) */
const STEP_W = 320;
const stepNode = (cx, y, o) => node({ x: cx - STEP_W / 2, y, w: STEP_W, h: 64, ...o });
const pillNode = (cx, y, o) => node({ x: cx - STEP_W / 2, y, w: STEP_W, h: 48, pill: true, ...o });

/* ================================================================== 3. comunicação com o RCC */
function comunicacao() {
  const W = 960;
  const H = 840;
  const cx = 288;
  const e = [];
  const n = [];
  e.push(edge([[cx, 88], [cx, 120]]), edge([[cx, 184], [cx, 216]]), edge([[cx, 280], [cx, 312]]));
  e.push(edge([[cx, 424], [cx, 456]]), labelSide(cx, 440, 'SIM'));
  e.push(edge([[cx, 520], [cx, 552]]));
  e.push(edge([[cx, 664], [cx, 696]], { kind: 'accent' }), labelSide(cx, 680, 'SIM'));
  e.push(edge([[408, 368], [560, 368]]), labelAbove(484, 368, 'NÃO'));
  e.push(edge([[408, 608], [560, 608]]), labelAbove(484, 608, 'NÃO'));
  n.push(pillNode(cx, 40, { kind: 'input', name: 'Rota pede ao cliente RCC', sub: ['método e parâmetros já validados'] }));
  n.push(stepNode(cx, 120, { tag: 'SOAP', name: 'Monta o envelope SOAP 1.1', sub: ['tempuri.org · SOAPAction · XML escapado'] }));
  n.push(stepNode(cx, 216, { tag: 'HTTPS', name: 'Envia ao RCC', sub: ['8 ao mesmo tempo · 40 s leitura · 60 s escrita'] }));
  n.push(diamond({ cx, y: 312, lines: ['Chegou resposta', 'XML a tempo?'] }));
  n.push(stepNode(cx, 456, { tag: 'XML', name: 'Lê o <resultado>', sub: ['código · mensagem · Item'] }));
  n.push(diamond({ cx, y: 552, lines: ['Código 00 para', 'este método?'] }));
  n.push(pillNode(cx, 696, { kind: 'focal', name: 'Sucesso: dados lidos e mapeados', sub: ['escritas ainda são reconsultadas'] }));
  n.push(node({ x: 560, y: 336, w: 320, h: 64, kind: 'security', tag: 'FALHA', name: 'Falha de transporte', sub: ['leitura: até 2 tentativas · escrita: nunca repete'] }));
  n.push(node({ x: 560, y: 576, w: 320, h: 64, kind: 'backend', tag: 'ERRO', name: 'Erro com o texto oficial do RCC', sub: ['negócio · credenciais · 99 = indisponível'] }));
  return {
    slug: 'comunicacao-rcc',
    title: 'Comunicação com o RCC',
    eyebrow: 'Fluxo · SITRAC',
    desc: 'Como uma chamada ao RCC é montada, enviada e interpretada: sucesso só com o código 00 do método; falhas de transporte em escrita viram resultado incerto e nunca são repetidas.',
    W,
    H,
    body: [
      ...e,
      ...n,
      legend(776, W, [
        { x: 32, swatch: 'decision', text: 'decisão' },
        { x: 152, swatch: 'focal', text: 'confirmado pelo RCC' },
        { x: 352, swatch: 'security', text: 'atenção: falha ou incerto' },
      ]),
    ].join('\n'),
  };
}

/* ================================================================== 4. emissão de CTR */
function emissao() {
  const W = 960;
  const H = 840;
  const cx = 288;
  const e = [];
  const n = [];
  e.push(edge([[cx, 88], [cx, 120]]), edge([[cx, 184], [cx, 216]]), edge([[cx, 280], [cx, 312]]));
  e.push(edge([[cx, 424], [cx, 456]]), labelSide(cx, 440, 'SIM'));
  e.push(edge([[cx, 568], [cx, 600]]), labelSide(cx, 584, 'SIM'));
  e.push(edge([[cx, 664], [cx, 696]], { kind: 'accent' }));
  e.push(edge([[408, 368], [560, 368]]), labelAbove(484, 368, 'NÃO'));
  e.push(edge([[408, 512], [560, 512]]), labelAbove(484, 512, 'NÃO'));
  n.push(pillNode(cx, 40, { kind: 'input', name: 'Pessoa confere e confirma', sub: ['“Emitir a CTR no RCC”, na tela de conferência'] }));
  n.push(stepNode(cx, 120, { tag: 'SITRAC', name: 'Valida o pedido', sub: ['sessão · CSRF · dados · Idempotency-Key'] }));
  n.push(stepNode(cx, 216, { tag: 'RCC', name: 'Chama o RCC uma só vez', sub: ['um dos 5 métodos SolicitaCTR*, sem repetir'] }));
  n.push(diamond({ cx, y: 312, lines: ['Resposta clara', 'do RCC?'] }));
  n.push(diamond({ cx, y: 456, lines: ['Código 00 para', 'este método?'] }));
  n.push(stepNode(cx, 600, { tag: 'RCC', name: 'Reconsulta a CTR no RCC', sub: ['ConsultaCTRs pelo número · só confere'] }));
  n.push(pillNode(cx, 696, { kind: 'focal', name: 'CTR emitida no RCC', sub: ['número do RCC · situação reconsultada'] }));
  n.push(node({ x: 560, y: 336, w: 320, h: 64, kind: 'security', tag: 'INCERTO', name: 'Resultado incerto', sub: ['não repete sozinho · manda conferir a lista'] }));
  n.push(node({ x: 560, y: 480, w: 320, h: 64, kind: 'backend', tag: 'RECUSADA', name: 'RCC recusou', sub: ['mostra o texto oficial · nada foi emitido'] }));
  return {
    slug: 'emissao-ctr',
    title: 'Fluxo de emissão de CTR',
    eyebrow: 'Fluxo · SITRAC',
    desc: 'A emissão só é dada como feita quando o RCC devolve o código 00; depois a CTR é reconsultada para mostrar a situação. Resposta ilegível vira resultado incerto e a repetição fica por conta da pessoa.',
    W,
    H,
    body: [
      ...e,
      ...n,
      legend(776, W, [
        { x: 32, swatch: 'decision', text: 'decisão' },
        { x: 152, swatch: 'focal', text: 'confirmado pelo RCC' },
        { x: 352, swatch: 'security', text: 'atenção: incerto' },
      ]),
    ].join('\n'),
  };
}

/* ================================================================== 5. consulta */
function consulta() {
  const W = 960;
  const H = 768;
  const cx = 480;
  const e = [];
  const n = [];
  e.push(edge([[cx, 88], [cx, 120]]));
  e.push(edge([[340, 176], [168, 176], [168, 280]]), labelAbove(254, 176, 'SIM'));
  e.push(edge([[cx, 232], [cx, 280]]), labelSide(cx, 256, 'NÃO'));
  e.push(edge([[cx, 344], [cx, 376]]));
  e.push(edge([[cx, 488], [cx, 520]]), labelSide(cx, 504, 'SIM'));
  e.push(edge([[620, 432], [692, 432]]), labelAbove(656, 432, 'NÃO'));
  e.push(edge([[cx, 584], [cx, 624]], { kind: 'accent' }));
  e.push(edge([[168, 344], [168, 648], [320, 648]], { kind: 'accent' }));
  n.push(pillNode(cx, 40, { kind: 'input', name: 'Painel, lista ou obras pede dados', sub: ['GET /api/ctrs · /resumo · /obras'] }));
  n.push(diamond({ cx, y: 120, w: 280, lines: ['Cópia de até 30 s', 'desta empresa?'] }));
  n.push(node({ x: 48, y: 280, w: 240, h: 64, kind: 'store', tag: 'CACHE', name: 'Usa a cópia guardada', sub: ['só da mesma prefeitura e empresa'] }));
  n.push(stepNode(cx, 280, { tag: 'RCC', name: 'Consulta o RCC', sub: ['ConsultaCTRs por situação · ListaMTRs'] }));
  n.push(diamond({ cx, y: 376, w: 280, lines: ['RCC respondeu', 'com código 00?'] }));
  n.push(stepNode(cx, 520, { tag: 'CACHE', kind: 'store', name: 'Guarda por 30 s e mapeia', sub: ['chave: prefeitura + empresa + situação'] }));
  n.push(node({ x: 692, y: 400, w: 240, h: 64, kind: 'security', tag: 'ERRO', name: 'Mostra “Não carregou”', sub: ['com Tentar de novo · nunca um 0'] }));
  n.push(pillNode(cx, 624, { kind: 'focal', name: 'Mostra os dados', sub: ['com “Consultado no RCC às hh:mm”'] }));
  return {
    slug: 'consulta',
    title: 'Fluxo de consulta',
    eyebrow: 'Fluxo · SITRAC',
    desc: 'Cada leitura usa uma cópia de até 30 segundos da mesma empresa ou consulta o RCC; se o RCC não responde, a tela mostra que não carregou, nunca um número inventado.',
    W,
    H,
    body: [
      ...e,
      ...n,
      legend(704, W, [
        { x: 32, swatch: 'decision', text: 'decisão' },
        { x: 152, swatch: 'store', text: 'cache por prefeitura e empresa' },
        { x: 400, swatch: 'focal', text: 'dados lidos do RCC' },
        { x: 592, swatch: 'security', text: 'falha mostrada, sem dado velho' },
      ]),
    ].join('\n'),
  };
}

emit('01-arquitetura', arquitetura());
emit('02-autenticacao', autenticacao());
emit('03-comunicacao-rcc', comunicacao());
emit('04-emissao-ctr', emissao());
emit('05-consulta', consulta());
