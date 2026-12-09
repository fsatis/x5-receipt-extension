(function(){
let __X5DATA = globalThis.__X5_DATA__ || window.__X5_INLINE_DATA__ || null;
let __X5BOOTED = 0;
const __X5T = setInterval(() => { const d = globalThis.__X5_DATA__ || window.__X5_INLINE_DATA__; if (d && d.receipts && d.receipts.length && (!__X5DATA || !__X5DATA.receipts)) { __X5DATA = d; if (!__X5BOOTED) { __X5BOOTED = 1; try { boot(); } catch (e) { console.error('dash boot:', e); const c = document.getElementById('cnt'); if (c) c.textContent = '— ошибка отрисовки дашборда: ' + e.message; } } } }, 120);
setTimeout(() => clearInterval(__X5T), 8000);
const DATA = __X5DATA;
// Пустая база (после «Удалить все чеки» или до первого синка) — тоже «нет данных»:
// без этого условия boot() не запускается (ждёт длину receipts), и страница
// висела на скелетоне вечно вместо блока «Данные не загружены»
if (!DATA || !DATA.receipts || !DATA.receipts.length) { const c = document.getElementById('cnt'); if (c) c.textContent = '— данные не загружены, обновите их в попапе расширения'; if (document.body) document.body.classList.add('data-missing'); }
// ==== ГРАНИЦА ЗАГОЛОВКА/ТЕЛА ШАБЛОНА: маркер tests/prepare.js (guardMark) ====






// Всё выше — мост загрузчика (живёт только в main.js, шаблон его не копирует),
// всё ниже — тело template.html; правьте через prepare.js, не руками.












// Тело шаблона (template.html — источник для prepare.js): хелперы → состояние и фильтры →
// KPI → графики → инфляция → аномалии → таблицы → CSV → render()/boot().
// Палитра — только для пончика категорий и его легенды; акценты и статусы дашборда
// живут в CSS-переменных (--acc, --bad, --ok), поэтому в объекте нет мёртвых ключей.
const C = {pal: ['#56b4e9','#e69f00','#009e73','#f0e442','#0072b2','#d55e00','#cc79a7','#2dd4bf','#a78bfa','#f87171','#fbbf24','#34d399','#60a5fa','#fb923c','#22d3ee','#e879f9','#94a3b8']};
const money0 = v => Math.round(v).toLocaleString('ru-RU') + ' ₽';
const num = (v,d=0) => Number(v).toLocaleString('ru-RU',{minimumFractionDigits:d,maximumFractionDigits:d});
/* Цена товара: круглые остаются круглыми (459 ₽), копеечные не округляются
   вверх — 39,90 ₽, а не «40 ₽» (для KPI-сумм есть money0) */
const price = v => num(v, v % 1 ? 2 : 0) + ' ₽';
const ruDate = s => s ? s.split('-').reverse().join('.') : '';
const med = a => { if(!a.length) return 0; const b=[...a].sort((x,y)=>x-y); const m=b.length>>1;
  return b.length%2 ? b[m] : (b[m-1]+b[m])/2; };
const plural = (n, f) => { const a=Math.abs(n)%100, b=a%10;
  return a>10&&a<20 ? f[2] : b>1&&b<5 ? f[1] : b===1 ? f[0] : f[2]; };
const MON = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];
// сезонная категория для infl(): объявлена на уровне модуля — раньше сидела ВНУТРИ niceNum(),
// а использовалась в infl(), и любой запуск сезонной ветки падал бы ReferenceError
const CAT_W = new Set(['Овощи, фрукты, грибы']);
function niceNum(v, ceil) {
  // красивый шаг/потолок для подписей оси: 1-2-5*10^n (ceil=true — округление вверх)
  if (!isFinite(v) || v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  const nice = ceil ? (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10)
                    : (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10);
  return nice * mag;
}
/* Горизонтальная сетка оси Y с подписями (доли от «красивого» шага).
   dash — штриховая линия, кроме нулевой (неполные месяцы в легенде) */
function yGrid(svg, P, W, ih, ticks, fmt, {tickX = 6, dash = false} = {}) {
  ticks.forEach(f => {
    const y = P.t + ih - ih * f;
    svg.appendChild(el('line', {x1:P.l, x2:W-P.r, y1:y, y2:y, class:'axis',
      ...(dash ? {'stroke-dasharray': f ? '2 4' : '0'} : {})}));
    const t = el('text', {x:P.l-tickX, y:y+3.5, class:'tick', 'text-anchor':'end'});
    t.textContent = fmt(f);
    svg.appendChild(t);
  });
}
const NS = 'http://www.w3.org/2000/svg';
const el = (t, a={}) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); return n; };
// экранирование строк из чеков: названия товаров/адреса приходят из ответа X5
// и не должны попадать в innerHTML сырыми (OWASP: инъекция в DOM расширения)
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const state = {q:'', month:'all', cat:'all', pt:'all', open:new Set(), item:null, sort:{key:'d', dir:-1}, infDir:1};
/* —— общие хелперы: раньше эти конструкты копипастились в каждом блоке —— */
const $ = id => document.getElementById(id);
const $q = sel => document.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
// Начало окна пресета «N дней» (или null) — одна формула на filtered(), winMonths() и anoms()
const minDate = () => state.days
  ? new Date(Date.now() - state.days * 86400000).toISOString().slice(0, 10) : null;
/* SVG-заголовок — нативный тултип фигуры (раньше: el('title') + textContent + append) */
const svgTitle = (node, text) => { const t = el('title'); t.textContent = text; node.appendChild(t); };
/* Заглушка пустой таблицы: <tr><td colspan=N class="muted">…</td></tr> */
const emptyRow = (cols, msg) => `<tr><td colspan="${cols}" class="muted">${msg}</td></tr>`;
/* Цвет %: рост — красный, падение — зелёный, ноль — серый (0% не «достижение») */
const pctCol = v => Math.abs(v) < 0.05 ? 'var(--mut)' : v > 0 ? 'var(--bad)' : 'var(--ok)';
/* Единый билдер карточки KPI: и сетка KPI, и карточки инфляции собираются им.
   cls — модификатор (.fill — растянуть на ячейку), vstyle — цвет значения */
const kpiCard = ({l, v, n, title, cls = '', vstyle = ''}) =>
  `<div class="kpi${cls ? ' ' + cls : ''}"${title ? ` title="${title}"` : ''}>` +
  `<div class="l">${l}</div><div class="v"${vstyle ? ` style="${vstyle}"` : ''}>${v}</div>` +
  (n ? `<div class="n">${n}</div>` : '') + `</div>`;
// адрес без почтового индекса и региона: «188641, Ленинградская обл., Всеволожский р-н,
// Всеволожск, Дорога Жизни, 12» → «Всеволожск, Дорога Жизни, 12» (полный — в title)
const shortPlace = (s) => (s||'').split(',').map(x=>x.trim()).filter(Boolean)
  .filter(x=>!/\d{6}/.test(x) && !/(обл\.?|край|респ\.?|р-н|округ)/i.test(x)).join(', ');


function sortRows(rs){
  const {key, dir} = state.sort;
  const cmp = {
    d: (a,b)=> (a.d+(a.t||'')).localeCompare(b.d+(b.t||'')),
    t: (a,b)=> (a.t||'').localeCompare(b.t||''),
    brand: (a,b)=> String(a.brand||'').localeCompare(String(b.brand||''), 'ru'),
    n: (a,b)=> a.items.length-b.items.length,
    total: (a,b)=> (a.total||0)-(b.total||0),
  }[key];
  return cmp ? [...rs].sort((a,b)=>dir*cmp(a,b)) : rs;
}
/* Чеки периода (месяц / пресеты дней) — без фильтров позиций. «Средний чек»
   и график среднего чека считаются по ним: выбор категории или поиск не
   меняют метрику посещения магазина, меняется только её предмет. */
function filteredPeriod(){
  const minD = minDate();
  return DATA.receipts.filter(r=>{
    if (state.month!=='all' && r.m!==state.month) return false;
    if (minD && r.d < minD) return false;
    // тип чека: доставка и покупка в магазине — разные метрики (доставка —
    // не поход в магазин), поэтому фильтр влияет и на KPI, и на графики
    if (state.pt==='delivery' && !r.del) return false;
    if (state.pt==='shop' && r.del) return false;
    return true;
  });
}
function filtered(){
  const q = state.q.trim().toLowerCase();
  const out = filteredPeriod().filter(r=>{
    if (state.cat!=='all' && !r.items.some(i=>i.c===state.cat)) return false;
    if (q){
      const hay = (r.brand+' '+r.place+' '+r.items.map(i=>i.n).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  return sortRows(out);
}
/* Все календарные месяцы выбранного окна фильтра (дни/месяц), а не только
   месяцы, где есть чеки: раньше брались месяцы истории с чеками, и фильтр
   «год» на данных за 4 месяца показывал 4 столбца вместо 12. Месяцы без
   покупок рисуются нулём — это и есть «все месяцы выбранного фильтра».
   Формула окна та же, что в filtered(). */
function winMonths(){
  const from = minDate() || DATA.period.from;
  const to = state.days ? new Date().toISOString().slice(0,10) : DATA.period.to;
  const keys = [];
  let y = +from.slice(0,4), m = +from.slice(5,7);
  const yE = +to.slice(0,4), mE = +to.slice(5,7);
  while (y < yE || (y === yE && m <= mE)){
    const k = `${y}-${String(m).padStart(2,'0')}`;
    if (state.month === 'all' || state.month === k) keys.push(k);
    if (++m > 12){ m = 1; y++; }
  }
  return { keys, from, to };
}
/* Позиция проходит фильтры категории/поиска. Поиск — по названию позиции или
   по магазину/точке чека: чек, найденный по бренду, целиком попадает в
   выборку позиций (как было в itemsOf). */
function passItem(r, i){
  if (state.cat!=='all' && i.c!==state.cat) return false;
  const q = state.q.trim().toLowerCase();
  if (q && !i.n.toLowerCase().includes(q) && !(r.brand+' '+r.place).toLowerCase().includes(q)) return false;
  return true;
}
function itemsOf(rs){
  const out=[];
  rs.forEach(r=>r.items.forEach(i=>{
    if (!passItem(r,i)) return;
    out.push({...i, d:r.d, r});
  }));
  return out;
}
/* «Расходы» чека по фильтрам позиций: без фильтров — полная сумма чека
   (значения как раньше), при фильтре категории/поиска — сумма только
   прошедших фильтр позиций. KPI «Расходы», «Расходы по месяцам», «Точки
   покупок» и центр бублика считают через неё — все расходные числа сходятся. */
function spendOf(r){
  if (state.cat==='all' && !state.q.trim()) return r.total;
  return r.items.reduce((a,i)=> passItem(r,i) ? a+i.t : a, 0);
}

/* ---------- KPI ---------- */
function kpis(rs, its, prs){
  const sum = rs.reduce((a,r)=>a+spendOf(r),0); // «Расходы» — по фильтрам позиций
  const pn = prs.length;
  const rsum = prs.reduce((a,r)=>a+r.total,0);  // «Средний чек» — чеки периода:
  const n = rs.length;                          // категория и поиск на него не влияют
  const big = prs.reduce((a,r)=>r.total>a.total?r:a, prs[0]||{total:0});
  // самый дорогой/дешёвый товар — по ЦЕНЕ ЗА ЕДИНИЦУ среди позиций, прошедших
  // фильтры категории/поиска (в отличие от «Среднего чека», это про товары)
  const priced = its.filter(i=>i.p>0);
  const pricey = priced.reduce((a,i)=> a && a.p>=i.p ? a : i, null);
  const cheapo = priced.reduce((a,i)=> a && a.p<=i.p ? a : i, null);
  const days = new Set(rs.map(r=>r.d)).size || 1;
  // месяцы в ТЕКУЩЕЙ ВЫБОРКЕ, а не во всём периоде: раньше при фильтре «январь»
  // KPI делил январские чеки на 12 месяцев и показывал «0,4 чеков в месяц»
  const monSel = new Set(rs.map(r=>r.m)).size || 1;
  // баллы и оплата баллами — по чекам ПЕРИОДА (prs), как «Средний чек»: раньше
  // брались из DATA.stats (весь набор раз и навсегда) и не менялись при выборе
  // месяца/пресета. Категория и поиск на них не влияют — они свойство чека.
  const bns = prs.reduce((a,r)=>a+(r.bonus||0),0);
  const pp = prs.reduce((a,r)=>a+(r.ppaid||0),0);
  const pc = prs.filter(r=>(r.ppaid||0)>0).length;
  // «Сэкономлено на акциях» — тоже по чекам периода (та же история с DATA.stats):
  // только промо-скидки disc, знаменатель — сумма цен без скидок (reg)
  const discP = prs.reduce((a,r)=>a+(r.disc||0),0);
  const regP = prs.reduce((a,r)=>a+(r.reg ?? r.total ?? 0),0);
  const arr = [
    ['Расходы', money0(sum), `${n} ${plural(n,['чек','чека','чеков'])} · ${its.length} ${plural(its.length,['позиция','позиции','позиций'])}`],
    ['Средний чек', money0(pn?rsum/pn:0), `максимум ${money0(big.total)} · ${ruDate(big.d)}`],
    ['Самый дорогой товар', pricey?price(pricey.p):'—',
      pricey?`${esc(pricey.n)} · ${ruDate(pricey.d)}`:'нет позиций'],
    ['Самый дешёвый товар', cheapo?price(cheapo.p):'—',
      cheapo?`${esc(cheapo.n)} · ${ruDate(cheapo.d)}`:'нет позиций'],
    ['Чеков в месяц', num(n/monSel,1), `за ${monSel} ${plural(monSel,['месяц','месяца','месяцев'])} в выборке`],
    ['Покупок в день', num(n/days,2), `в ${days} ${plural(days,['день','дня','дней'])} с покупками`],
  ];
  if (bns > 0)
    // цифра «списано» убрана: поле bspent (движения баллов) и ppaid (платежи
    // 3208) — разные источники и на разных данных расходились («списано 0 ₽»
    // рядом с «Оплачено 1 282 ₽»). Списания — в карточке «Оплачено баллами».
    arr.push(['Баллы X5 начислено', money0(bns), 'начисления за период']);
  if (pp > 0)
    arr.push(['Оплачено баллами', money0(pp),
              `оплачено баллами в ${pc} ${plural(pc,['чеке','чеках','чеках'])}; не учитывается как скидка`]);
  if (discP > 0)
    arr.push(['Сэкономлено на акциях', money0(discP),
              `${num(discP/(regP||1)*100,1)}% от цены без скидок`]);
  const tips = {
    'Самый дорогой товар': 'Максимальная цена за единицу среди позиций, прошедших фильтры категории и поиска. Дата — когда была совершена эта покупка.',
    'Самый дешёвый товар': 'Минимальная цена за единицу среди позиций, прошедших фильтры категории и поиска. Дата — когда была совершена эта покупка.',
    'Баллы X5 начислено': 'Баллы, начисленные за покупки по чекам выбранного периода (месяц или пресет). На категорию и поиск не реагирует.',
    'Оплачено баллами': 'Часть суммы чеков выбранного периода, оплаченная баллами. Не является скидкой и не учитывается в «Сэкономлено». На категорию и поиск не реагирует.',
    'Сэкономлено на акциях': 'Разница между суммой без скидок и оплаченной суммой по чекам выбранного периода (месяц или пресет) — только промо-скидки; оплата баллами способ оплаты и в расчёт не входит. На категорию и поиск не реагирует.',
  };
  const html = arr;
  $('kpis').innerHTML =
    html.map(([l,v,n]) => kpiCard({l, v, n, title: tips[l]})).join('');
}

/* ---------- бар-чарт по месяцам ---------- */
function monthChart(rs){
  const host = $('ch-month'); host.innerHTML='';
  const { keys, from, to } = winMonths();
  if (!keys.length){
    host.innerHTML = '<div class="hint">нет месяцев в выбранном периоде</div>';
    return;
  }
  const agg = {};
  keys.forEach(m=>agg[m]={sum:0,n:0});
  rs.forEach(r=>{ if(!agg[r.m]) agg[r.m]={sum:0,n:0}; agg[r.m].sum+=spendOf(r); agg[r.m].n++; });
  const n = keys.length;
  const H=230;
  const P={l:44,r:8,t:12,b:26};
  const SLOT = 52; // слот месяца при масштабе 1:1: подпись месяца и сумма не слипаются
  const need = P.l+P.r + n*SLOT;  // ширина графика при масштабе 1:1, px
  const W = Math.max(560, need);  // единицы viewBox: тесно — не сживаем, а даём прокрутку
  // месяц неполный: обрезан окном фильтра или границами данных
  const partial = k => k===from.slice(0,7) || k===to.slice(0,7)
                    || k===DATA.period.from.slice(0,7) || k===DATA.period.to.slice(0,7);
  const hasPartial = keys.some(partial);
  const max = Math.max(...keys.map(k=>agg[k].sum),1)*1.12;
  const svg = el('svg',{viewBox:`0 0 ${W} ${H}`, style:`min-width:${need}px`});
  const iw = W-P.l-P.r, ih = H-P.t-P.b;
  const nt = niceNum(max, true);
  yGrid(svg, P, W, ih, [0,.25,.5,.75,1], f => num(nt * f), {tickX:7, dash:true});
  const gap = iw/n, bw = Math.min(gap*0.66, 46);
  keys.forEach((k,i)=>{
    const v=agg[k].sum, h=ih*(v/max), x=P.l+gap*i+(gap-bw)/2, y=P.t+ih-h;
    const r = el('rect',{x,y,width:bw,height:Math.max(h,1),rx:3,
      fill: partial(k)? 'url(#hatch)':'var(--acc)', class:'bar'});
    svgTitle(r, `${k}: ${money0(v)} · ${agg[k].n} ${plural(agg[k].n,['чек','чека','чеков'])}${partial(k)?' · неполный месяц':''}`);
    svg.appendChild(r);
    if (v>0){
      const tv=el('text',{x:x+bw/2,y:y-5,class:'tick','text-anchor':'middle',fill:'var(--mut)'});
      tv.textContent = num(v)+(partial(k)?'*':''); svg.appendChild(tv);
    }
    const [yy,mm]=k.split('-');
    const tl=el('text',{x:P.l+gap*i+gap/2,y:H-9,class:'tick','text-anchor':'middle'});
    tl.textContent = MON[+mm-1]+' '+yy.slice(2); svg.appendChild(tl);
  });
  if (hasPartial){
    const defs=el('defs');
    const pat=el('pattern',{id:'hatch',width:6,height:6,patternTransform:'rotate(45)',patternUnits:'userSpaceOnUse'});
    pat.appendChild(el('rect',{width:6,height:6,fill:'rgba(227,6,19,.14)'}));
    pat.appendChild(el('rect',{width:2.4,height:6,fill:'rgba(227,6,19,.55)'}));
    defs.appendChild(pat); svg.insertBefore(defs, svg.firstChild);
  }
  // прокрутка вместо сжатия: все месяцы окна видны читаемо (масштаб 1:1),
  // лишние месяцы уходят в горизонтальный скролл
  const sc = document.createElement('div');
  sc.className = 'chscroll';
  sc.appendChild(svg);
  host.appendChild(sc);
  sc.scrollLeft = sc.scrollWidth; // последние месяцы — сразу на виду
  // Сноска вынесена из SVG под график: внутри (y=H-3 при подписях оси H-9)
  // она прилипала к месяцам. В обычном потоке не наезжает и переносится по ширине карточки.
  if (hasPartial){
    const fn=document.createElement('div');
    fn.style.cssText='font-size:11px;color:var(--dim);margin-top:5px;line-height:1.5';
    fn.textContent='* неполный месяц (штриховка): период начинается или заканчивается в середине месяца';
    host.appendChild(fn);
  }
}

/* ---------- пончик категорий ---------- */
function catChart(rs, its){
  const host = $('ch-cat'); host.innerHTML='';
  const agg = {};
  // Сектора и легенда — позиции, прошедшие фильтры (как «Ключевые товары»):
  // при фильтре категории бублик показывает одну категорию (100%).
  // Центр — те же «Расходы», что в KPI и на графике по месяцам.
  its.forEach(i=>agg[i.c]=(agg[i.c]||0)+i.t);
  const rows = Object.entries(agg).sort((a,b)=>b[1]-a[1]);
  const spend = rs.reduce((a,r)=>a+spendOf(r),0);
  const total = rows.reduce((s,[,v])=>s+v,0) || 1;
  // цвет категории стабильный — по позиции в справочнике DATA.cats, а не в
  // текущей сортировке: иначе при смене фильтра цвета «плывут» между категориями
  const colorOf = k => C.pal[(Math.max(DATA.cats.indexOf(k),0)*3+1)%C.pal.length];
  const size=168, r=62, cx=size/2, cy=size/2, C2=2*Math.PI*r;
  const svg = el('svg',{viewBox:`0 0 ${size} ${size}`,width:size,height:size,style:'flex:none;width:168px'});
  let off=0;
  rows.forEach(([k,v],i)=>{
    const frac=v/total;
    const c = el('circle',{cx,cy,r,fill:'none',stroke:colorOf(k),'stroke-width':26,
      'stroke-dasharray':`${Math.max(frac*C2-1.5,0.4)} ${C2}`,'stroke-dashoffset':-off,transform:`rotate(-90 ${cx} ${cy})`});
    svgTitle(c, `${k}: ${money0(v)} (${(frac*100).toFixed(1)}%)`);
    svg.appendChild(c); off+=frac*C2;
  });
  // центр = сумма по ЧЕКАМ (та же, что в KPI «Расходы»), а не по позициям —
  // раньше цифры расходились на ±1 ₽ и подрывали доверие
  const c1=el('text',{x:cx,y:cy+5,'text-anchor':'middle',fill:'var(--fg)','font-size':'15','font-family':'ui-monospace,monospace','font-weight':'600'});
  c1.textContent = Math.round(spend).toLocaleString('ru-RU'); svg.appendChild(c1);
  svgTitle(svg, 'Доли рассчитаны по суммам позиций, итог — по чекам. X5 округляет суммы позиций, возможна разница ±1 ₽');
  host.appendChild(svg);
  const lg=document.createElement('div'); lg.className='lg'; lg.style.flex='1'; lg.style.minWidth='180px';
  lg.innerHTML = rows.map(([k,v],i)=>`<div class="lgrow ${state.cat===k?'on':''}" data-cat="${esc(k)}">
     <span class="sw" style="background:${colorOf(k)}"></span>
     <span class="lgname">${esc(k)}</span>
     <span class="lgval">${num(v/total*100,1)}% · ${Math.round(v)} ₽</span></div>`).join('');
  $$('.lgrow[data-cat]', lg).forEach(e=>e.onclick=()=>{
    state.cat = state.cat===e.dataset.cat ? 'all' : e.dataset.cat;
    $('cat').value = state.cat; render();
  });
  host.appendChild(lg);
}
/* ---------- средний чек линией ---------- */
/* Средний чек по месяцам. Приходит prs — чеки периода без фильтров позиций:
   выбор категории или поиск не меняют график (метрика посещения магазина). */
function avgChart(prs){
  const host=$('ch-avg'); host.innerHTML='';
  const { keys } = winMonths(); // окно фильтра: вне его месяцы не показываем — нули врут
  const agg={}; keys.forEach(m=>agg[m]={s:0,n:0});
  prs.forEach(r=>{ (agg[r.m]=agg[r.m]||{s:0,n:0}); agg[r.m].s+=r.total; agg[r.m].n++; });
  // месяц без чеков — не «средний чек 0», а отсутствие данных: линию по нему
  // не строим (в «Расходы по месяцам» нули уместны, здесь — нет)
  const ks=keys.filter(k=>agg[k].n>0);
  if (!ks.length){ host.innerHTML='<div class="hint">нет чеков в выбранном периоде</div>'; return; }
  const vals=ks.map(k=>agg[k].s/agg[k].n);
  const W=320,H=170,P={l:34,r:10,t:12,b:22};
  const max=Math.max(...vals,1)*1.15, iw=W-P.l-P.r, ih=H-P.t-P.b;
  const svg=el('svg',{viewBox:`0 0 ${W} ${H}`});
  const nt = niceNum(max, true);
  yGrid(svg, P, W, ih, [0,.5,1], f => num(nt * f), {tickX:6});
  const pts=vals.map((v,i)=>[P.l+ (ks.length>1? iw*i/(ks.length-1):iw/2), P.t+ih-ih*(v/max)]);
  if (pts.length>1){
    svg.appendChild(el('path',{d:'M'+pts.map(p=>p.join(' ')).join(' L'),fill:'none',stroke:'var(--acc)','stroke-width':2,'stroke-linejoin':'round'}));
  }
  pts.forEach((p,i)=>{
    const c=el('circle',{cx:p[0],cy:p[1],r:3.2,fill:'var(--card)',stroke:'var(--acc)','stroke-width':2});
    svgTitle(c, `${ks[i]}: ${money0(vals[i])}`); svg.appendChild(c);
  });
  ks.forEach((k,i)=>{ if(i%2||ks.length<7){const [yy,mm]=k.split('-');
    const t=el('text',{x:pts[i][0],y:H-8,class:'tick','text-anchor':'middle'}); t.textContent=MON[+mm-1]; svg.appendChild(t);} });
  host.appendChild(svg);
}

/* ---------- места ---------- */
function placeChart(rs){
  const host=$('ch-place'); host.innerHTML='';
  const agg={}; rs.forEach(r=>{const k=(r.brand? r.brand.replace(/^Покупка (в|на)\s+/,'')+' | '+(r.place||''):r.place||r.brand); agg[k]=(agg[k]||0)+spendOf(r);});
  const rows=Object.entries(agg).sort((a,b)=>b[1]-a[1]).slice(0,6);
  const max=Math.max(...rows.map(r=>r[1]),1);
  const short = shortPlace;
  const brandOf = (s) => /Пятёрочка/i.test(s) ? 'Пятёрочка' : /Перекрёсток/i.test(s) ? 'Перекрёсток' : /Чижик/i.test(s) ? 'Чижик' : '';
  host.innerHTML = rows.map(([k,v])=>{
    const brand = brandOf(k);
    const label = (brand? brand+' · ':'') + short(k);
    return `<div class="hbrow"><div class="t"><span title="${esc(k)}" style="max-width:62%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(label)}</span><b>${money0(v)}</b></div>
     <div class="hbar"><i style="width:${(v/max*100).toFixed(1)}%"></i></div></div>`;
  }).join('');
}

/* ---------- часы ---------- */
function hoursChart(rs){
  const host=$('ch-hours'); host.innerHTML='';
  const c=new Array(24).fill(0); rs.forEach(r=>{const h=+((r.t||'00:00').slice(0,2)); if(!isNaN(h)) c[h]++;});
  const W=320,H=150,P={l:22,r:8,t:10,b:20};
  const max=Math.max(...c,1)*1.15, iw=W-P.l-P.r, ih=H-P.t-P.b, bw=iw/24*0.72;
  const svg=el('svg',{viewBox:`0 0 ${W} ${H}`});
  [[0,Math.round(max/1.15)],[1,0]].forEach(([f,val])=>{
    const y=P.t+ih-ih*f;
    svg.appendChild(el('line',{x1:P.l,x2:W-P.r,y1:y,y2:y,class:'axis'}));
    const t=el('text',{x:P.l-5,y:y+3.5,class:'tick','text-anchor':'end'}); t.textContent=val; svg.appendChild(t);
  });
  c.forEach((v,i)=>{
    const h=ih*(v/max);
    const r=el('rect',{x:P.l+iw*i/24+(iw/24-bw)/2,y:P.t+ih-h,width:bw,height:Math.max(h,1),rx:2,
      fill: v? 'var(--acc)':'var(--accent-dim)',class:'bar'});
    svgTitle(r, `${String(i).padStart(2,'0')}:00 — ${v} ${plural(v,['чек','чека','чеков'])}`); svg.appendChild(r);
    if(i%6===0){const t=el('text',{x:P.l+iw*i/24+iw/48,y:H-6,class:'tick','text-anchor':'middle'}); t.textContent=i+':00'; svg.appendChild(t);}
  });
  const pmi=c.indexOf(Math.max(...c));
  const px=P.l+iw*pmi/24+iw/48, py=P.t+ih-ih*(Math.max(...c)/max)-7;
  const pl=el('text',{x:px,y:Math.max(py,14),class:'tick','text-anchor':'middle','font-weight':'bold'}); pl.textContent=`${String(pmi).padStart(2,'0')}:00 — ${Math.max(...c)}`;
  svg.appendChild(el('line',{x1:px,x2:px,y1:P.t+ih-ih*(Math.max(...c)/max),y2:P.t+ih,class:'axis','stroke-dasharray':'1 3'}));
  svg.appendChild(pl);
  host.appendChild(svg);
}

/* ---------- цена товара ---------- */
function priceChart(){
  const sel=$('itemSel');
  const opts=DATA.series.map(s=>`<option value="${esc(s.norm)}">${esc(s.name)} — ${s.points.length} покупок</option>`).join('');
  sel.innerHTML=opts;
  if(!state.item && DATA.series.length) state.item=DATA.series[0].norm;
  if(state.item) sel.value=state.item;
  sel.onchange=()=>{state.item=sel.value; priceChart();};
  const host=$('ch-price'); host.innerHTML='';
  const s=DATA.series.find(x=>x.norm===state.item); if(!s) return;
  // пункт легенды «чек с оплатой баллами» показываем только когда такие точки в серии есть:
  // такие чеки участвуют в истории цен (реальная цена = нетто + списанные баллы),
  // но легенда без точек в серии выглядела бы мёртвой и вводила бы в заблуждение
  const lgPts=$('lgPts'); if(lgPts) lgPts.style.display = s.points.some(p=>p.pts)?'':'none';
  const P={l:44,r:12,t:14,b:24}, W=520, H=200, iw=W-P.l-P.r, ih=H-P.t-P.b;
  const ps=s.points, min=Math.min(...ps.map(p=>p.p))*0.96, max=Math.max(...ps.map(p=>p.p))*1.04;
  const X=i=>P.l+(ps.length>1?iw*i/(ps.length-1):iw/2), Y=v=>P.t+ih-ih*((v-min)/((max-min)||1));
  const svg=el('svg',{viewBox:`0 0 ${W} ${H}`});
  // красивые тики: шаг 1-2-5×10ⁿ; при малом диапазоне показываем десятые
  const rawStep=(max-min)/3||1, mag=Math.pow(10,Math.floor(Math.log10(rawStep)));
  const nice=[1,2,5,10].map(m=>m*mag).find(s=>s>=rawStep)||mag*10;
  const t0=Math.ceil(min/nice)*nice;
  for(let v=t0; v<=max+1e-9; v+=nice){
    const y=P.t+ih-ih*((v-min)/((max-min)||1));
    svg.appendChild(el('line',{x1:P.l,x2:W-P.r,y1:y,y2:y,class:'axis'}));
    const t=el('text',{x:P.l-6,y:y+3.5,class:'tick','text-anchor':'end'});
    t.textContent=num(v, nice<1?2:0); svg.appendChild(t);
  }
  svg.appendChild(el('path',{d:'M'+ps.map((p,i)=>`${X(i)} ${Y(p.p)}`).join(' L'),fill:'none',stroke:'var(--acc)','stroke-width':2}));
  ps.forEach((p,i)=>{
    // цветная маркировка: обычная / по акции / чек с оплатой баллами
    const col = p.promo ? 'var(--warn)' : p.pts ? 'var(--vio)' : 'var(--acc)';
    const c=el('circle',{cx:X(i),cy:Y(p.p),r:3.6,fill:col,stroke:'var(--card)','stroke-width':1.6});
    svgTitle(c, `${p.d}: ${p.p.toFixed(2)} ₽ × ${p.q}${p.promo?' · по акции':''}${p.pts?' · чек с баллами':''}`); svg.appendChild(c);
  });
  const stepLbl = Math.max(1, Math.ceil(ps.length/6));
  ps.forEach((p,i)=>{ if(i%stepLbl===0||i===ps.length-1){const t=el('text',{x:X(i),y:H-7,class:'tick','text-anchor':'middle'});
    t.textContent=p.d.slice(8,10)+'.'+p.d.slice(5,7); svg.appendChild(t);} });
  host.appendChild(svg);
}

/* ---------- инфляция ---------- */
/* Данные блока: у каждого товара с повторными покупками первая vs последняя. */
function inflStats(its){
  const by={}; its.forEach(i=>{(by[i.norm]=by[i.norm]||[]).push(i);});
  const diffs=[];
  Object.entries(by).forEach(([k,v])=>{
    if(v.length<2) return;
    v.sort((a,b)=>a.d>b.d?1:-1);
    const a=v[0], b=v[v.length-1];
    if(a.d===b.d) return;
    const ps=v.map(x=>x.p).filter(Boolean); if(ps.length<2) return;
    const m=med(ps);
    if(ps.some(x=>x<m*0.4)) return;      // промо-цена ломает сравнение
    const pa=a.p, pb=b.p;
    if(!pa||!pb) return;
    const sea = (DATA.spanDays<60) && CAT_W.has((a.n.split('·')[0]||a.n).trim()) ? 1 : 0;
    diffs.push({name:a.n, from:a.d, to:b.d, pa, pb, pct:(pb/pa-1)*100, q:v.length, sea,
                base: pa*(a.q||1)}); // вес для индекса: траты базового периода (первая покупка)
  });
  diffs.sort((a,b)=>(b.pct-a.pct)*state.infDir);
  const inflated=diffs.filter(d=>d.pct>2), defl=diffs.filter(d=>d.pct<-2);
  const neutral=diffs.filter(d=>d.pct>=-2&&d.pct<=2);
  const zeros=diffs.filter(d=>Math.abs(d.pct)<0.05).length;
  const avg=diffs.length? med(diffs.filter(d=>!d.sea).map(d=>d.pct)) : 0;
  // Индекс корзины (Ласпейреса): Σ(базовые траты × ценовое отношение) / Σбазовых трат.
  // Вес — траты БАЗОВОГО (первого) периода: по сумме за весь период получился бы
  // индекс Пааше — дорогие товары покупали реже и их рост занизился бы.
  const baseSum=diffs.reduce((s,d)=>s+d.base,0);
  const idx=baseSum? (diffs.reduce((s,d)=>s+d.base*(d.pb/d.pa),0)/baseSum-1)*100 : 0;
  return {diffs, inflated, defl, neutral, zeros, avg, idx};
}
/* Верх блока: строка метрик (индекс, медиана) + строка счётчиков по порогу ±2%.
   Ячейки .icell делят ширину поровну, .kpi.fill тянется на высоту строки */
function inflCards(s){
  const {diffs, inflated, defl, neutral, zeros, avg, idx} = s;
  const cell = p => `<div class="icell">${kpiCard(p)}</div>`;
  const share = n => `${n}<span class="vdim"> / ${diffs.length}</span>`;
  return `
    <div class="irow">
      ${cell({l:'Индекс корзины', cls:'fill', v:`${idx>0?'+':''}${num(idx,1)}%`,
        vstyle:`color:${pctCol(idx)}`, n:'вес: доля в тратах базового периода'})}
      ${cell({l:'Медиана по товарам', cls:'fill', v:`${avg>0?'+':''}${num(avg,1)}%`,
        vstyle:`color:${pctCol(avg)}`, n:`${zeros} из ${diffs.length} позиций — цена не менялась`})}
    </div>
    <div class="irow">
      ${cell({l:'Подорожали >2%', cls:'fill', v:share(inflated.length), vstyle:'color:var(--bad)'})}
      ${cell({l:'Подешевели >2%', cls:'fill', v:share(defl.length), vstyle:'color:var(--ok)'})}
      ${cell({l:'В пределах ±2%', cls:'fill', v:share(neutral.length), vstyle:'color:var(--mut)',
        n:`из них ${zeros} — цена не менялась`})}
    </div>`;
}
/* Переключатель состава таблицы: рост или падение (стрелка Δ в шапке делает то же) */
const inflToggles = () => `
    <div class="igap">
      <button class="chip${state.infDir===1?' on':''}" data-dir="1" style="padding:5px 12px;font-size:12px">Лидеры роста</button>
      <button class="chip${state.infDir===-1?' on':''}" data-dir="-1" style="padding:5px 12px;font-size:12px">Лидеры падения</button>
    </div>`;
/* Таблица: топ-30 активного направления и заглушки, когда выборка пуста */
function inflTable(s){
  const {diffs, inflated, defl} = s;
  const view = state.infDir===1 ? inflated : defl; // как в активной карточке
  const row = d => `<tr title="сравнение первой и последней покупки · покупок: ${d.q}"><td style="font-size:12px">${esc(d.name)}<span class="cat-tag">${d.q}×</span></td>
            <td style="font-size:11px;color:var(--mut);white-space:nowrap">${ruDate(d.from)} → ${ruDate(d.to)}</td>
            <td class="num" style="color:var(--mut)">${num(d.pa,2)}</td>
            <td class="num">${num(d.pb,2)}</td>
            <td class="num" style="color:var(--${d.pct>0?'bad':'ok'})">${d.pct>0?'+':''}${num(d.pct,0)}%</td></tr>`;
  // пустая выборка (например, после фильтра по категории без повторных покупок):
  // пустая таблица без объяснения выглядит как сломанный блок
  const body = !diffs.length
    ? emptyRow(5, 'По выбранным фильтрам нет товаров с повторными покупками — сравнение невозможно')
    : view.length
      ? view.slice(0,30).map(row).join('')
      : emptyRow(5, state.infDir===1
          ? 'По выбранным фильтрам нет подорожавших более чем на 2%'
          : 'По выбранным фильтрам нет подешевевших более чем на 2%');
  return `
    <div class="scroll" style="max-height:420px"><table><thead><tr>
      <th>Товар</th><th>Период</th><th class="num">Было</th><th class="num">Стало</th>
      <th class="num" id="inflSort" style="cursor:pointer" title="переключатель: лидеры роста / лидеры падения">Δ ${state.infDir===1?'▲':'▼'}</th></tr></thead><tbody>
      ${body}
      </tbody></table></div>`;
}
/* Сборка блока: статистика → карточки → переключатель → таблица; перерисовывается
   только сам блок (фильтры и KPI не трогаются) */
function infl(its){
  const host=$('infl');
  const st = inflStats(its);
  host.innerHTML = inflCards(st) + inflToggles() + inflTable(st);
  const rerender = () => { const cur=filtered(); infl(itemsOf(cur)); }; // пересчёт только блока
  $$('[data-dir]', host).forEach(b => b.onclick = () => { state.infDir = +b.dataset.dir; rerender(); });
  $('inflSort').onclick = () => { state.infDir *= -1; rerender(); };
}
/* ---------- аномалии ---------- */
// inline SVG (Lucide-стиль) вместо эмодзи: шрифты эмодзи пляшут по ОС
const AICONS = {
  '📈':'<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  '🏷️':'<path d="M20.6 13.4 12 22 2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8Z"/><circle cx="7" cy="7" r="1.5"/>',
  '♻️':'<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>',
  '🌙':'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  '💸':'<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  '🪙':'<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9.5c0-1 1.3-1.5 3-1.5s3 .5 3 1.5-1.3 1.5-3 1.5-3 .5-3 1.5 1.3 1.5 3 1.5 3-.5 3-1.5"/>',
  '🎁':'<rect x="3" y="8" width="18" height="4"/><path d="M12 8v13M5 12v9h14v-9"/><path d="M12 8c-2 0-4-1-4-3s3-2 4 3c1-5 4-4 4-3s-2 3-4 3Z"/>',
  '🔍':'<circle cx="11" cy="11" r="7"/><path d="m21 21-4.5-4.5"/>',
};
const aicon = (n) => {
  const body = AICONS[n] || '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11v5"/>';
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${body}</svg>`;
};
function anoms(){
  const host=$('anoms');
  // Пересчёт по периоду фильтра (дни/месяц — как KPI; категория и поиск не
  // влияют, чтобы «доля алкоголя» и дубли не считались на обрезанной выборке).
  // Мост __X5_ANOM__ даёт loader.js; если его нет (внешняя вставка шаблона) —
  // берём готовый список из DATA.
  const A=globalThis.__X5_ANOM__;
  let list=DATA.anomalies;
  if(A&&A.recs&&A.recs.length){
    const minD=minDate();
    const recs=A.recs.filter(r=>
      (state.month==='all'||r.receiptDate.slice(0,7)===state.month)&&
      (!minD||r.receiptDate>=minD));
    list=recs.length?A.anomalies(recs,A.buildSeries(recs)):[];
  }
  host.innerHTML = list.map(a=>`<div class="a ${a.lvl}">
    <div class="ic" style="display:flex;align-items:center">${aicon(a.icon)}</div><div><div class="tt">${esc(a.title)}</div><div class="dd">${esc(a.text)}</div></div></div>`).join('')
    || '<div class="muted">Отклонений не выявлено.</div>';
}

/* ---------- топ товаров ---------- */
function topItems(rs, its){
  const tb=$q('#topItems tbody');
  const agg={};
  // Сумма (s) — реально оплачено по чекам; Ср. цена — из РЕАЛЬНЫХ цен (p,
  // до списания баллов): баллы списаны ранее, в «расходы» они не входят,
  // а цена единицы должна быть честной (иначе строки с баллами дают 0,09 ₽)
  its.forEach(i=>{const k=i.norm; (agg[k]=agg[k]||{n:i.n,q:0,s:0,r:0,c:i.c}).q+=i.q;
    agg[k].s+=i.t; agg[k].r+=(i.p!=null?(i.q||1)*i.p:(i.t||0));});
  const rows=Object.entries(agg).sort((a,b)=>b[1].s-a[1].s).slice(0,40);
  tb.innerHTML = rows.map(([k,v])=>`<tr class="toprow" data-norm="${esc(k)}" title="Нажмите, чтобы открыть график цены товара">
    <td style="font-size:12px" title="${esc(v.n)}"><span style="display:inline-block;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom">${esc(v.n)}</span><span class="cat-tag">${esc(v.c)}</span></td>
    <td class="num">${v.q.toFixed(v.q%1?2:0)}</td><td class="num">${num(v.s)}</td>
    <td class="num" style="color:var(--mut)">${num(v.q?v.r/v.q:0,2)}</td></tr>`).join('')
    || emptyRow(4, 'Нет данных по выбранным фильтрам');
  // кросс-линк: клик по товару открывает его график цены (товар берётся только из series —
  // с историей повторных покупок; иначе графика не будет)
  $$('.toprow', tb).forEach(tr=>tr.onclick=()=>{
    const k = tr.dataset.norm;
    if (!DATA.series.some(s=>s.norm===k)) return;
    state.item = k;
    priceChart();
    $('ch-price').scrollIntoView({behavior:'smooth', block:'center'});
  });
}

/* ---------- таблица чеков ---------- */
const PAGE = 50;
function receiptsTable(rs){
  const tb=$q('#recs tbody');
  const pages = Math.max(1, Math.ceil(rs.length/PAGE));
  state.page = Math.min(state.page||1, pages);
  const slice = rs.slice((state.page-1)*PAGE, state.page*PAGE);
  const nav = pages>1
    ? ` <button class="pgbtn" data-pg="prev" ${state.page<=1?'disabled':''}>‹</button>`+
      ` <span class="pgnum">${state.page} / ${pages}</span>`+
      ` <button class="pgbtn" data-pg="next" ${state.page>=pages?'disabled':''}>›</button>`
    : '';
  $('cnt').innerHTML =
    `— показано ${slice.length} из ${rs.length}, всего в базе ${DATA.receipts.length}${nav}`;
  $$('#cnt .pgbtn').forEach(b=>b.onclick=()=>{
    state.page += b.dataset.pg==='next'?1:-1;
    render({keepPage:true}); // страницу не сбрасываем
  });
  tb.innerHTML = slice.map(r=>{
    const open = state.open.has(r.id);
    const head = `<tr class="rec ${open?'open':''}" data-id="${esc(r.id)}">
      <td style="white-space:nowrap"><span class="chev">▸</span> ${ruDate(r.d)}</td>
      <td class="num">${r.t||''}</td>
      <td>${esc(r.brand)}${r.del?' <span class="pill" style="font-size:10px;padding:1px 7px" title="заказ доставки">доставка</span>':''}</td>
      <td class="muted" title="${esc(r.place||'')}" style="font-size:11.5px;max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(shortPlace(r.place)||r.place||'')}</td>
      <td class="num">${r.items.length}</td>
      <td class="num"><b>${num(r.total,2)}</b>${r.disc>0?`<div style="font-size:10.5px;color:var(--ok)" title="скидка по акциям">−${num(r.disc,2)}</div>`:''}</td></tr>`;
    if(!open) return head;
    const rows = r.items.map(i=>`<div class="item">
        <span class="nm">${esc(i.n)}<span class="cat-tag">${esc(i.c)}</span></span>
        <span class="qt">${i.q%1?i.q.toFixed(3):i.q} × ${i.p!=null?num(i.p,2):'—'}${(i.pr&&i.p&&i.pr>i.p+0.001)?` <s style="color:var(--dim)">${num(i.pr,2)}</s>`:''}${(i.pts||0)>0?` <span style="font-size:10.5px;color:var(--dim)" title="списано баллами при оплате чека">−${num(i.pts,2)} баллами</span>`:''}</span>
        <span class="pr">${num(i.t,2)}</span></div>`).join('');
  const pays = [r.card?`карта ${num(r.card,2)}`:'', r.cash?`нал. ${num(r.cash,2)}`:'', (r.ppaid||0)>0?`баллы ${num(r.ppaid,2)}`:'']
      .filter(Boolean).join(', ');  // card/cash заполняются normalize() из payments X5, баллы — из pointsPaid
    return head + `<tr><td colspan="6" style="padding:0 8px 10px 8px"><div class="items">${rows}
      <div class="muted" style="margin-top:8px;font-size:11px">ФД ${r.fd||'—'} · ФПД ${r.fpd||'—'} · оплата: ${pays||'—'}</div></div></td></tr>`;
  }).join('');
  $$('.rec', tb).forEach(tr=>tr.onclick=()=>{
    const id=tr.dataset.id;
    state.open.has(id)?state.open.delete(id):state.open.add(id);
    receiptsTable(rs); // та же страница, без сброса
  });
}

/* ---------- экспорт CSV (с учётом фильтров и сортировки) ---------- */
function csvNum(v){ return v==null || v==='' ? '' : String(v).replace('.', ','); }
// текстовые ячейки: защита от Excel-формул (OWASP CSV Injection) — =,+,-,@ в начале
// строки Excel исполняет как формулу; названия товаров приходят из внешнего ответа X5.
// Числа идут через csvNum — их не трогаем, чтобы не ломать форматы
function csvCell(v){
  v = v==null ? '' : String(v);
  // защита от Excel-формул (OWASP CSV Injection): =,+,-,@ в начале Excel исполняет
  // как формулу, названия товаров приходят из внешнего ответа X5.
  // Числа не трогаем: отрицательные скидки строк (баллы вычтены из акционной
  // скидки, их 173 в реальных чеках) иначе уезжали в Excel как текст «'-4,5».
  // Числа идут через csvNum — их не трогаем, чтобы не ломать форматы
  if (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(?:[.,]\d+)?$/.test(v)) v = "'" + v;
  return /[",;\n\r]/.test(v) ? '"'+v.replace(/"/g,'""')+'"' : v;
}
function csvExport(){
  const rs = filtered();
  const head = ['Дата','Время','Магазин','Точка','Тип чека','Позиций','Чек: сумма','Чек: без скидок','Чек: скидка',
                'Оплачено баллами','Баллы начислено','Баллы списано',
                'Товар','Кол-во','Ед.','Цена за ед.','Строка: сумма','Строка: скидка','Строка: списано баллами','Категория'];
  const rows = [head];
  for (const r of rs){
    const base = [r.d, r.t||'', r.brand||'', r.place||'', r.del?'доставка':'магазин', r.items.length,
      csvNum(r.total), csvNum(r.reg), csvNum(r.disc), csvNum(r.ppaid), csvNum(r.bonus), csvNum(r.bspent)];
    if (!r.items.length) rows.push([...base, '', '', '', '', '', '', '', '']);
    for (const i of r.items)
      rows.push([...base, i.n, csvNum(i.q), i.u||'шт', csvNum(i.p), csvNum(i.t), csvNum(i.disc), csvNum(i.pts), i.c]);
  }
  // BOM, чтобы Excel открывал файл как UTF-8; разделитель ';' и запятые в числах — под русскую локаль
  const csv = '\ufeff' + rows.map(r=>r.map(csvCell).join(';')).join('\r\n');
  const blob = new Blob([csv], {type:'text/csv;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `x5-receipts_${DATA.period.from}_${DATA.period.to}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href), 10000);
  // подтверждение действия: юзер видит, что выгрузка прошла и сколько строк попало
  const box=$('toasts'); if(!box) return;
  const t=document.createElement('div'); t.className='toast';
  t.textContent=`Выгрузка завершена: ${rs.length} ${plural(rs.length,['чек','чека','чеков'])} (с учётом фильтров)`;
  box.appendChild(t);
  setTimeout(()=>{t.classList.add('out'); setTimeout(()=>t.remove(),350);},2600);
}

/* ---------- сортировка таблицы чеков ---------- */
const SORT_LABELS = {d:'Дата', t:'Время', brand:'Магазин', n:'Позиций', total:'Сумма'};
function paintSort(){
  $$('#recs thead th[data-key]').forEach(th=>{
    const k = th.dataset.key;
    th.textContent = SORT_LABELS[k] + (state.sort.key===k ? (state.sort.dir>0?' ▲':' ▼') : '');
  });
}

/* пресеты периода: подсветка активного чипа (30д / 90д / год / весь период) */
function paintChips(){
  $$('.chips .chip').forEach(b=>{
    const active = (b.dataset.days==='' && !state.days) || (b.dataset.days!=='' && state.days===+b.dataset.days);
    b.style.background = active ? 'var(--acc)' : ''; b.style.color = active ? '#fff' : '';
  });
}
/* сброс условий: одна функция для кнопки в шапке и «сбросить условия» в пустой
   выборке — раньше они разошлись (пустая кнопка не трогала пресет периода,
   а шапка не обновляла подсветку чипов) */
function resetFilters(){
  state.q=''; state.month='all'; state.cat='all'; state.pt='all'; state.days=null; state.page=1;
  $('q').value='';
  $('month').value='all';
  $('cat').value='all';
  $('pt').value='all';
  paintChips();
  render();
}
function renderActiveFilters(){
  const box=$('afbox'), chips=$('afchips');
  const list=[];
  if (state.q.trim()) list.push({k:'q', t:`поиск: «${state.q.trim()}»`});
  if (state.month!=='all'){const [y,m]=state.month.split('-'); list.push({k:'month', t:`период: ${MON[+m-1]} ${y}`});}
  if (state.cat!=='all') list.push({k:'cat', t:`категория: ${state.cat}`});
  if (state.pt!=='all') list.push({k:'pt', t: state.pt==='delivery'?'тип: доставка':'тип: покупка в магазине'});
  if (!list.length){box.style.display='none'; chips.innerHTML=''; return;}
  box.style.display='flex';
  chips.innerHTML = list.map(c=>`<span class="af">${esc(c.t)}<button data-k="${c.k}" title="убрать фильтр">×</button></span>`).join('');
  $$('button', chips).forEach(b=>b.onclick=()=>{
    const k=b.dataset.k;
    if (k==='q'){state.q=''; $('q').value='';}
    if (k==='month'){state.month='all'; $('month').value='all';}
    if (k==='cat'){state.cat='all'; $('cat').value='all';}
    if (k==='pt'){state.pt='all'; $('pt').value='all';}
    render(); // смена фильтра — на первую страницу (см. render)
  });
}
// keepPage=true — вызов из пагинации таблицы: страницу не сбрасываем
function render({keepPage=false}={}){
  renderActiveFilters();
  if (!keepPage) state.page = 1; // смена фильтров/сортировки — на первую страницу
  const rs = filtered(), its = itemsOf(rs); // позиции считаем один раз и раздаём ниже
  const prs = filteredPeriod();            // чеки периода — база «Среднего чека»
  $('emptybox').style.display = rs.length? 'none':'block';
  $('emptyreset').onclick = resetFilters;
  kpis(rs, its, prs);
  monthChart(rs); catChart(rs, its); avgChart(prs); placeChart(rs); hoursChart(rs);
  topItems(rs, its); receiptsTable(rs);
  infl(its);
  anoms(); // пересчёт наблюдений: только период (дни/месяц), см. anoms()
}
function boot(){
  if (!DATA || !DATA.receipts || !DATA.period) return; // данные ещё не доехали — setInterval повторит boot()
  if (!DATA.receipts.length) {
    // пустая база: data-missing обычно уже поставил мост загрузчика, но boot идёт
    // сам по себе (строка ниже) — закрепляем и НЕ рисуем: period.from/to не определены,
    // render() падал в winMonths (.slice у undefined), а KPI успевали показать нули
    document.body.classList.add('data-missing');
    return;
  }
  document.body.classList.add('ready'); // скелетон загрузки скрыть, контент показать
  $('subtitle').textContent =
    `Период: ${ruDate(DATA.period.from)} — ${ruDate(DATA.period.to)} · источник: история покупок X5 Клуб`;
  $('src').textContent = DATA.source;
  $('foot').innerHTML =
    `Данные: ${DATA.receipts.length} ${plural(DATA.receipts.length,['покупка','покупки','покупок'])} из истории X5 Клуб · `+
    `${DATA.receipts.reduce((a,r)=>a+r.items.length,0)} ${plural(DATA.receipts.reduce((a,r)=>a+r.items.length,0),['позиция','позиции','позиций'])} · `+
    `${DATA.months.length} ${plural(DATA.months.length,['месяц','месяца','месяцев'])} в периоде. Сформировано ${DATA.generated}.<br>`+
    `Обновление: кнопка «Обновить» в попапе расширения загружает историю за заданную глубину месяцев. Выгрузка данных — кнопка «Выгрузка CSV» справа в меню разделов.`;
  const mSel=$('month');
  mSel.innerHTML = '<option value="all">Все месяцы</option>' +
    DATA.months.map(m=>{const [y,mm]=m.split('-');return `<option value="${m}">${MON[+mm-1]} ${y}</option>`;}).join('');
  mSel.onchange=()=>{state.month=mSel.value; render();};
  const cSel=$('cat');
  cSel.innerHTML='<option value="all">Все категории</option>'+
    DATA.cats.map(c=>`<option value="${c}">${c}</option>`).join('');
  cSel.onchange=()=>{state.cat=cSel.value; render();};
  const pSel=$('pt');
  pSel.value=state.pt;
  pSel.onchange=()=>{state.pt=pSel.value; render();};
  let qTimer=null;
  $('q').oninput=e=>{
    clearTimeout(qTimer);
    qTimer=setTimeout(()=>{state.q=e.target.value; render();},160); // render сбрасывает страницу
  };
  // пресеты периода: 30д / 90д / год / всё
  const chips=document.createElement('div');
  chips.className='chips'; chips.style.cssText='display:flex;gap:6px;margin:10px 0 0;flex-wrap:wrap';
  chips.innerHTML = [[30,'30 дней'],[90,'90 дней'],[365,'год'],[null,'весь период']]
    .map(([d,label])=>`<button class="ghost chip" data-days="${d??''}" style="width:auto;padding:5px 12px;margin:0;font-size:12px">${label}</button>`).join('');
  cSel.parentNode.insertBefore(chips, cSel.nextSibling);
  $$('.chip', chips).forEach(b=>b.onclick=()=>{
    state.days = b.dataset.days==='' ? null : +b.dataset.days; paintChips(); render();});
  paintChips();
  $('reset').onclick=resetFilters;
  $('csv').onclick=csvExport;
  $$('#recs thead th[data-key]').forEach(th=>{
    th.onclick=()=>{
      const k=th.dataset.key;
      if (state.sort.key===k) state.sort.dir=-state.sort.dir;
      else state.sort={key:k, dir:1};
      paintSort(); receiptsTable(filtered());
    };
  });
  paintSort();
  priceChart(); render(); // наблюдения отдаёт render() → anoms()
}
__X5BOOTED = 1; try { boot(); } catch (e) { console.error('dash boot:', e); const c = document.getElementById('cnt'); if (c) c.textContent = '— ошибка отрисовки дашборда: ' + e.message; }


/* ---------- nav scroll-spy ---------- */
(function(){
  const links = $$('#dashnav .navlink');
  const targets = links.map(a=>document.querySelector(a.getAttribute('href'))).filter(Boolean);
  if (!targets.length) return;
  const spy = new IntersectionObserver(es => {
    es.forEach(e => {
      if (e.isIntersecting)
        links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#'+e.target.id));
    });
  }, {rootMargin:'-40px 0px -70% 0px', threshold:0});
  targets.forEach(t => spy.observe(t));
})();

/* ——— тестовый доступ (tests/run_tests.js, Node): чистые функции/состояние без DOM ———
   Экспорт живёт внутри IIFE и на обычную работу страницы не влияет: шаблон
   остаётся самодостаточным, браузер получает тот же объект, что и раньше — его
   просто никто не читает. Тесты гоняют main.js с заглушками document/setInterval. */
globalThis.__X5_TEST__ = { state, DATA, filtered, filteredPeriod, itemsOf, passItem, spendOf,
  winMonths, sortRows, csvCell, csvNum, esc, med, plural, ruDate, minDate, kpiCard, pctCol,
  emptyRow, shortPlace, niceNum, inflStats, inflCards, set: (patch) => Object.assign(state, patch) };
})();
