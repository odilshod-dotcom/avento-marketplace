// Source: apexinsurance.uz, 23.12.2026. Update here when tariffs change.
const step = (name, info) => ({ name, info });
const CAR = step('Автомобиль и владелец', 'авто и страхователь');
const FIRST = step('Программа', 'продукт и цена');
const LAST = step('Заявка', 'проверим и свяжемся');

const PRODUCTS = [
  { id: 'osago', name: 'ОСАГО', tag: 'Авто', img: 'insurance', from: 'от 112 000 сум', lead: 'Обязательная ответственность автовладельца',
    intro: 'Тариф установлен государством. Договор на год.', steps: [FIRST, CAR, LAST],
    plans: [{ name: 'Обязательный полис', badge: 'По закону', tone: 'blue', info: 'Ущерб другим людям по вашей вине', ring: '12', unit: 'мес', part: 1, price: 112000, from: true }],
    note: 'Итоговая цена зависит от типа транспорта, территории использования и срока.' },
  { id: 'mini', name: 'Миникаско', tag: 'Авто', img: 'car-repair', from: 'от 200 000 сум', lead: 'Ремонт после ДТП по фиксированной цене',
    intro: 'Цена фиксированная: не зависит ни от машины, ни от стажа. Договор на год.', steps: [FIRST, CAR, LAST],
    plans: [
      { name: 'Миникаско', badge: 'ДТП', tone: 'blue', info: 'Страховая сумма 10 млн', ring: '10', part: 0.4, cover: 10000000, price: 200000 },
      { name: 'Автороад', badge: 'Базовое', tone: 'teal', info: 'Страховая сумма 10 млн', ring: '10', part: 0.4, cover: 10000000, price: 150000 },
      { name: 'Автороад+', badge: 'Расширенное', tone: 'green', info: 'Страховая сумма 25 млн', ring: '25', part: 1, cover: 25000000, price: 750000 },
      { name: 'Газобаллон — метан', badge: 'Метан', tone: 'orange', info: 'Страховая сумма 6 млн', ring: '6', part: 0.24, cover: 6000000, price: 25000 },
      { name: 'Газобаллон — пропан', badge: 'Пропан', tone: 'orange', info: 'Страховая сумма 4 млн', ring: '4', part: 0.16, cover: 4000000, price: 20000 },
    ], note: '' },
  { id: 'kasko', name: 'КАСКО', tag: 'Авто', img: 'car-detailing', from: 'от 1% стоимости в год', lead: 'ДТП, угон, стихия — по стоимости машины',
    intro: 'Цена зависит от стоимости машины. Договор на год.', steps: [FIRST, CAR, step('Осмотр', 'видео с телефона'), LAST],
    plans: [
      { name: 'Старт', badge: 'Старт', tone: 'teal', info: 'Автомобиль', part: 0.33, rate: 0.01 },
      { name: 'Плюс', badge: 'Плюс', tone: 'orange', info: 'Автомобиль · НС 30 млн · ответственность 20 млн', part: 0.66 },
      { name: 'Чемпион', badge: 'Чемпион', tone: 'green', info: 'Автомобиль · НС 50 млн · ответственность 30 млн', part: 1 },
    ],
    note: 'Выплата по каждой части — до её суммы. Перед оплатой нужен видео-осмотр машины с телефона (около 2 минут). Полис действует через 3 дня после оплаты. Онлайн — машины не старше 10 лет и не дороже 600 млн сум.' },
  { id: 'home', name: 'Мой дом', tag: 'Имущество', img: 'home', from: 'от 29 000 сум', lead: 'Стены, ремонт, вещи и ответственность перед соседями',
    intro: 'Одна программа покрывает стены, ремонт, вещи и ответственность перед соседями.', steps: [FIRST, step('Объект и владелец', 'кадастр и страхователь'), LAST],
    plans: [
      { name: 'Базовая', badge: 'Базовая', tone: 'teal', info: 'Стены 15 млн · внутри 7,45 млн', ring: '25', part: 0.25, cover: 25000000, price: 29000 },
      { name: 'Расширенная', badge: 'Расширенная', tone: 'blue', info: 'Стены 30 млн · внутри 14,9 млн', ring: '50', part: 0.5, cover: 50000000, price: 49000 },
      { name: 'Максимальная', badge: 'Максимальная', tone: 'green', info: 'Стены 60 млн · внутри 29,8 млн', ring: '100', part: 1, cover: 100000000, price: 99000 },
    ], note: 'Выплата по каждой части — до её суммы. Для оформления понадобится кадастровый номер.' },
];

const LIMIT = 600000000;
const NS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);
const num = (n) => Math.round(n).toLocaleString('ru-RU');
const sum = (n) => `${num(n)} сум`;
let product = PRODUCTS[0];
let plan = 0;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

const carValue = () => Number($('car').value.replace(/\D/g, '')) || 0;
const carOk = () => carValue() > 0 && carValue() <= LIMIT;

function priceOf(p) {
  if (product.id !== 'kasko') return (p.from ? 'от ' : '') + sum(p.price);
  if (!carOk()) return 'после расчёта';
  return p.rate ? `от ${sum(carValue() * p.rate)}` : 'после расчёта';
}

function ring(p) {
  const box = el('span', 'ring');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  for (const cls of ['track', 'arc']) {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('class', cls); c.setAttribute('cx', '32'); c.setAttribute('cy', '32'); c.setAttribute('r', '28');
    if (cls === 'arc') c.setAttribute('stroke-dasharray', `${(p.part * 175.9).toFixed(1)} 175.9`);
    svg.append(c);
  }
  const text = product.id === 'kasko' ? (carOk() ? num(carValue() / 1000000) : '—') : p.ring;
  const label = el('span', 'ring-text');
  label.append(el('b', '', text), el('small', '', p.unit || 'млн'));
  box.append(svg, label);
  return box;
}

function renderPlans() {
  $('plans').replaceChildren(...product.plans.map((p, i) => {
    const b = el('button', `plan ${p.tone}`);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(i === plan));
    const body = el('span', 'plan-body');
    body.append(el('span', 'badge', p.badge), el('strong', '', p.name), el('span', 'info', p.info), el('em', '', priceOf(p)));
    b.append(ring(p), body);
    b.addEventListener('click', () => { plan = i; renderPlans(); });
    return b;
  }));
  const p = product.plans[plan];
  $('s-tag').textContent = product.tag;
  $('s-name').textContent = product.name;
  $('s-plan').textContent = p.name;
  const cover = product.id === 'kasko' ? (carOk() ? carValue() : 0) : p.cover;
  $('s-cover').textContent = cover ? sum(cover) : '—';
  $('s-price').textContent = product.id === 'kasko' && !carOk() ? 'укажите стоимость' : priceOf(p);
  const blocked = product.id === 'kasko' && !carOk();
  $('go').classList.toggle('off', blocked);
  $('go').disabled = blocked;
}

function render() {
  $('title').textContent = product.name;
  $('lead').textContent = product.lead;
  $('intro').textContent = product.intro;
  $('note').textContent = product.note;
  $('calc').hidden = product.id !== 'kasko';
  $('steps').replaceChildren(...product.steps.map((s, i) => {
    const li = el('li', i === 0 ? 'on' : '');
    const text = el('span', '', s.name);
    text.append(el('small', '', s.info));
    li.append(el('b', '', String(i + 1)), text);
    return li;
  }));
  $('products').replaceChildren(...PRODUCTS.map((item) => {
    const b = el('button', 'product');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(item === product));
    if (item.img !== 'home') {
      const img = el('img');
      img.src = `/img/cat/${item.img}.png`;
      img.alt = '';
      b.append(img);
    } else {
      b.append(el('span', 'house', '⌂'));
    }
    b.append(el('small', '', item.tag), el('strong', '', item.name), el('span', '', item.from));
    b.addEventListener('click', () => { product = item; plan = item.id === 'kasko' ? 1 : 0; history.replaceState(null, '', `#${item.id}`); render(); });
    return b;
  }));
  renderPlans();
  if (typeof resetForm === 'function') resetForm();
}

$('chips').replaceChildren(...[150, 250, 400, 600].map((m) => {
  const b = el('button', 'chip', `${m} млн`);
  b.type = 'button';
  b.addEventListener('click', () => { $('car').value = num(m * 1000000); renderPlans(); });
  return b;
}));
$('car').addEventListener('input', () => { const v = carValue(); $('car').value = v ? num(v) : ''; renderPlans(); });
product = PRODUCTS.find((p) => `#${p.id}` === location.hash) || PRODUCTS[0];
plan = product.id === 'kasko' ? 1 : 0;
render();
