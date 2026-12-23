// Step-by-step application form. Sends to POST /api/insurance-requests.
const REGIONS = ['г. Ташкент', 'Ташкентская область', 'Андижанская область', 'Бухарская область', 'Джизакская область', 'Кашкадарьинская область', 'Навоийская область', 'Наманганская область', 'Самаркандская область', 'Сурхандарьинская область', 'Сырдарьинская область', 'Ферганская область', 'Хорезмская область', 'Республика Каракалпакстан'];
const F = (name, label, extra = {}) => ({ name, label, ...extra });
const VEHICLE = [
  F('plate', 'Госномер автомобиля', { placeholder: '01 A123BC', pattern: '\\s*\\d{2}\\s*[A-Za-z0-9\\s]{5,9}', up: true }),
  F('techSeries', 'Серия техпаспорта', { placeholder: 'AAF', pattern: '[A-Za-z]{3}', maxLength: 3, up: true }),
  F('techNumber', 'Номер техпаспорта', { placeholder: '1234567', pattern: '\\d{7}', maxLength: 7, inputMode: 'numeric' }),
];
const OWNER = [
  F('name', 'Ф.И.О. владельца', { minLength: 5, autocomplete: 'name', wide: true }),
  F('passport', 'Паспорт или ID-карта', { placeholder: 'AA 1234567', pattern: '\\s*[A-Za-z]{2}\\s*\\d{7}\\s*', up: true }),
  F('birthDate', 'Дата рождения', { type: 'date' }),
  F('phone', 'Телефон', { type: 'tel', placeholder: '+998 90 123 45 67', autocomplete: 'tel' }),
  F('region', 'Область', { options: REGIONS }),
  F('district', 'Район', { minLength: 2 }),
  F('address', 'Адрес', { placeholder: 'улица, дом, квартира', minLength: 3, wide: true }),
];

let at = 0;
let sections = [];

function field(f) {
  const label = el('label', f.wide ? 'field wide' : 'field', f.label);
  let input;
  if (f.options) {
    input = el('select');
    input.append(new Option('Выберите', ''), ...f.options.map((o) => (Array.isArray(o) ? new Option(o[1], o[0]) : new Option(o, o))));
  } else {
    input = el('input', f.up ? 'up' : '');
    input.type = f.type || 'text';
    for (const k of ['placeholder', 'pattern', 'minLength', 'maxLength', 'inputMode', 'autocomplete']) if (f[k]) input[k] = f[k];
    if (f.type === 'date') input.max = new Date().toISOString().slice(0, 10);
  }
  input.name = f.name;
  input.required = true;
  label.append(input);
  return label;
}

function section(title, fields) {
  const s = el('fieldset');
  const grid = el('div', 'fields');
  grid.append(...fields.map(field));
  s.append(el('h2', '', title), grid);
  return s;
}

function driversSection() {
  const s = section('Срок и водители', [
    F('term', 'Срок полиса', { options: [['12', '12 месяцев'], ['6', '6 месяцев']] }),
    F('limited', 'Кто будет за рулём', { options: [['no', 'Любой водитель'], ['yes', 'Только указанные водители']] }),
  ]);
  const list = el('div');
  const add = el('button', 'ghost', '+ Добавить водителя');
  add.type = 'button';
  add.hidden = true;
  const addDriver = () => {
    if (list.children.length >= 5) return;
    const row = el('div', 'fields');
    row.append(field(F('driverName', 'Ф.И.О. водителя', { minLength: 5 })), field(F('driverLicense', 'Водительское удостоверение', { placeholder: 'AF 1234567', minLength: 5, up: true })));
    list.append(row);
  };
  add.addEventListener('click', addDriver);
  s.querySelector('[name="limited"]').addEventListener('change', (e) => {
    const on = e.target.value === 'yes';
    add.hidden = !on;
    list.replaceChildren();
    if (on) addDriver();
  });
  s.append(list, add);
  return s;
}

function sendSection() {
  const s = el('fieldset');
  const consent = el('label', 'check');
  const box = el('input');
  box.type = 'checkbox'; box.name = 'consent'; box.required = true;
  consent.append(box, el('span', '', 'Согласен на обработку моих персональных данных для расчёта и оформления полиса.'));
  s.append(el('h2', '', 'Проверьте и отправьте'), el('div', 'review'), consent);
  return s;
}

function resetForm() {
  const form = $('form');
  const owner = product.id === 'home'
    ? section('Объект и владелец', [F('cadastre', 'Кадастровый номер', { minLength: 5, wide: true }), ...OWNER])
    : section('Автомобиль и владелец', [...VEHICLE, ...OWNER]);
  sections = [owner];
  if (product.id === 'osago') sections.push(driversSection());
  if (product.id === 'kasko') {
    const s = el('fieldset');
    s.append(el('h2', '', 'Осмотр'), el('p', 'note', 'Перед оплатой нужен видео-осмотр автомобиля с телефона, около 2 минут. Отправлять видео сейчас не нужно: мы свяжемся и объясним, как его снять.'));
    sections.push(s);
  }
  sections.push(sendSection());
  const error = el('p', 'error');
  const row = el('div', 'nav-row');
  const back = el('button', 'btn back', '‹ Назад');
  back.type = 'button';
  back.addEventListener('click', () => show(at - 1));
  const next = el('button', 'btn', 'Продолжить ›');
  next.type = 'submit';
  row.append(back, next);
  form.replaceChildren(...sections, error, row);
  show(0);
}

/** at = 0 is the programme choice; 1..n are the form sections. */
function show(n) {
  at = n;
  $('program').hidden = n > 0;
  $('form').hidden = n === 0;
  $('go').hidden = n > 0;
  // hidden and disabled fieldsets are skipped by the browser's validation
  sections.forEach((s, i) => { s.hidden = i !== n - 1; s.disabled = i !== n - 1; });
  const last = n === sections.length;
  const submit = $('form').querySelector('[type="submit"]');
  if (submit) submit.textContent = last ? 'Отправить заявку' : 'Продолжить ›';
  const items = [...$('steps').children];
  // OSAGO has its own "term and drivers" step
  items.forEach((li, i) => li.classList.toggle('on', i === Math.min(n, items.length - 1)));
  if (last) review();
}

function values() {
  const data = {};
  const drivers = [];
  let driver = null;
  for (const input of $('form').querySelectorAll('input, select')) {
    if (input.name === 'driverName') { driver = { name: input.value }; drivers.push(driver); }
    else if (input.name === 'driverLicense') driver.license = input.value;
    else data[input.name] = input.type === 'checkbox' ? input.checked : input.value;
  }
  if (product.id === 'osago') { data.limited = data.limited === 'yes'; data.drivers = drivers; }
  if (product.id === 'kasko') data.carValue = carValue();
  return data;
}

function review() {
  const p = product.plans[plan];
  const v = values();
  const dl = el('dl');
  const rows = [['Продукт', `${product.name}, ${p.name}`], ['Цена', priceOf(p)], ['Владелец', v.name], ['Телефон', v.phone],
    product.id === 'home' ? ['Кадастр', v.cadastre] : ['Госномер', String(v.plate).toUpperCase()]];
  for (const [k, value] of rows) {
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', value));
    dl.append(d);
  }
  $('form').querySelector('.review').replaceChildren(dl);
}

async function send() {
  const form = $('form');
  const error = form.querySelector('.error');
  const submit = form.querySelector('[type="submit"]');
  sections.forEach((s) => { s.disabled = false; });
  const p = product.plans[plan];
  submit.disabled = true;
  error.textContent = '';
  try {
    const res = await fetch('/api/insurance-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values(), product: product.id, plan: p.name, quoted: priceOf(p) }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const fields = Object.values(body.error?.fields || {}).join('. ');
      throw new Error(fields || body.error?.message || 'Не удалось отправить заявку');
    }
    form.replaceChildren(el('h2', '', `Заявка № ${body.id} отправлена`), el('p', 'note', 'Мы проверим данные и свяжемся с вами по телефону, чтобы подтвердить цену и оформить полис.'));
    sections = [];
  } catch (e) {
    error.textContent = e.message;
    submit.disabled = false;
    sections.forEach((s, i) => { s.disabled = i !== at - 1; });
  }
}

$('go').addEventListener('click', () => { show(1); $('form').scrollIntoView({ behavior: 'smooth' }); });
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (at < sections.length) { show(at + 1); $('form').scrollIntoView({ behavior: 'smooth' }); } else send();
});
resetForm();
