// Base data (idempotent) + optional demo data for local development.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { all, get, run, tx, now } from './db.js';
import { migrate } from './migrate.js';
import { config } from './config.js';
import { hashPassword } from './lib/security.js';
import { logger } from './lib/logger.js';

const CATEGORIES = [
  ['insurance', 'Insurance', 'Motor insurance from licensed providers'],
  ['vehicle-check-up', 'Vehicle Check-up', 'Inspections and diagnostics'],
  ['car-repair', 'Car Repair', 'Mechanical and body repair'],
  ['car-wash', 'Car Wash', 'Exterior and interior washing'],
  ['tire-services', 'Tire Services', 'Tire fitting, balancing and storage'],
  ['road-assistance', 'Road Assistance', 'Towing and roadside help'],
  ['car-detailing', 'Car Detailing', 'Polishing, coating and restoration'],
];
const ROLES = [
  ['Super Admin', ['*'], 1],
  ['Operations', ['partners.manage', 'services.manage', 'categories.manage', 'applications.manage'], 0],
  ['Support', ['customers.manage', 'applications.manage'], 0],
  ['Content Editor', ['content.manage'], 0],
];

export function ensureBaseData() {
  migrate();
  tx(() => {
    CATEGORIES.forEach(([slug, name, desc], i) =>
      run('INSERT OR IGNORE INTO categories (slug, name, description, sort_order) VALUES (?,?,?,?)', slug, name, desc, i));
    for (const [name, perms, sys] of ROLES) {
      run('INSERT OR IGNORE INTO roles (name, permissions, is_system) VALUES (?,?,?)', name, JSON.stringify(perms), sys);
    }
    if (!get(`SELECT 1 FROM users WHERE kind = 'staff' LIMIT 1`)) {
      const role = get(`SELECT id FROM roles WHERE name = 'Super Admin'`);
      let pw = config.adminPassword; const generated = !pw;
      if (generated) pw = randomBytes(12).toString('base64url');
      run(`INSERT INTO users (email, password_hash, name, kind, role_id) VALUES (?,?,?,'staff',?)`,
        config.adminEmail.toLowerCase(), hashPassword(pw), 'Administrator', role.id);
      if (generated) console.log(`\nFirst super admin created.\n  email:    ${config.adminEmail}\n  password: ${pw}\n  (shown once - change it after signing in)\n`);
      else logger.info('first super admin created', { email: config.adminEmail });
    }
    if (!get('SELECT 1 FROM reward_rules LIMIT 1')) {
      const ins = get(`SELECT id FROM categories WHERE slug = 'insurance'`);
      run(`INSERT INTO reward_rules (name, trigger_category_id, discount_type, discount_value, valid_days) VALUES (?,?,?,?,?)`,
        'Insurance purchase: 10% off partner services', ins.id, 'percent', 10, 90);
    }
  });
}

// ---- demo data: clearly fake businesses so the marketplace is not empty during development ----
function demo() {
  const cat = Object.fromEntries(all('SELECT slug, id FROM categories').map((c) => [c.slug, c.id]));
  const pw = hashPassword('Demo-pass-123');
  const partners = [
    ['Northgate Motor Insurance', 'insurance', 'Metropolis', 1, [['Comprehensive motor policy quote', 12000, 'from'], ['Third-party liability quote', 4500, 'from']]],
    ['Prime Auto Service', 'car-repair', 'Metropolis', 1, [['Full vehicle check-up', 6500, 'fixed'], ['Brake pad replacement', 14000, 'from'], ['Oil and filter change', 5500, 'fixed']]],
    ['Clearwater Car Wash', 'car-wash', 'Metropolis', 1, [['Exterior wash', 1500, 'fixed'], ['Interior and exterior wash', 3000, 'fixed']]],
    ['Roundabout Tires', 'tire-services', 'Riverton', 0, [['Seasonal tire swap', 4000, 'fixed'], ['Wheel balancing', 2500, 'fixed']]],
    ['Lumen Detailing Studio', 'car-detailing', 'Riverton', 1, [['Ceramic coating', 48000, 'from'], ['Interior deep clean', 9000, 'fixed']]],
    ['Checkpoint Diagnostics', 'vehicle-check-up', 'Metropolis', 1, [['Pre-trip safety inspection', 4500, 'fixed'], ['Computer diagnostics', 3500, 'fixed'], ['Pre-purchase vehicle check', 8000, 'from']]],
    ['Rapid Roadside', 'road-assistance', 'Metropolis', 1, [['Tow within city limits', 7500, 'fixed'], ['Battery jump start', 3000, 'fixed']]],
  ];
  tx(() => {
    partners.forEach(([name, c, city, rewards, svcs], i) => {
      const email = `partner${name === 'Checkpoint Diagnostics' ? 7 : i + (i > 5 ? 0 : 1)}@demo.avento.local`;
      if (get('SELECT 1 FROM users WHERE email = ?', email)) return;
      const u = run(`INSERT INTO users (email, password_hash, name, phone, kind) VALUES (?,?,?,?,'partner')`, email, pw, `${name} Owner`, '+10000000000');
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const p = run(`INSERT INTO partners (user_id, business_name, slug, description, city, address, phone, status, rewards_participating) VALUES (?,?,?,?,?,?,?,'approved',?)`,
        u.id, name, slug, `${name} is a demo provider used for local development.`, city, '1 Example Street', '+10000000000', rewards);
      for (let d = 1; d <= 6; d++) run('INSERT INTO availability (partner_id, weekday, opens, closes) VALUES (?,?,?,?)', p.id, d % 7, '09:00', '18:00');
      for (const [t, price, type] of svcs) {
        run(`INSERT INTO services (partner_id, category_id, title, description, price_cents, price_type, duration_min) VALUES (?,?,?,?,?,?,?)`,
          p.id, cat[c], t, `${t} provided by ${name}.`, price, type, 60);
      }
    });
    if (!get(`SELECT 1 FROM users WHERE email = 'customer@demo.avento.local'`)) {
      run(`INSERT INTO users (email, password_hash, name, phone, kind) VALUES ('customer@demo.avento.local', ?, 'Demo Customer', '+10000000001', 'customer')`, pw);
    }
  });
  if (!get('SELECT 1 FROM promotions LIMIT 1')) {
    const cat = (slug) => get('SELECT id FROM categories WHERE slug = ?', slug)?.id ?? null;
    for (const [title, body, badge, slug, order] of [
      ['Spring vehicle check-up', 'Book a check-up and get a written report.', '-15%', 'vehicle-check-up', 1],
      ['Winter-ready tyres', 'Seasonal tyre swap and balancing.', 'Offer', 'tire-services', 2],
      ['Insurance review', 'Compare motor policy quotes in one request.', null, 'insurance', 3],
    ]) run('INSERT INTO promotions (title, body, badge, category_id, sort_order) VALUES (?,?,?,?,?)', title, body, badge, cat(slug), order);
  }
  if (!get('SELECT 1 FROM news LIMIT 1')) {
    const img = (f) => readFileSync(new URL(`../web/site/img/${f}`, import.meta.url));
    const date = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10);
    for (const [title, body, file, type, daysAgo] of [
      ['Пример: AVENTO собирает автоуслуги в одном месте', 'Это пример новости для локальной проверки. Замените его в админке, раздел «Новости».', 'hero-small.webp', 'image/webp', 1],
      ['Пример: AVENTO теперь открывается прямо в Telegram', 'Это пример новости для локальной проверки.', null, null, 3],
      ['Пример: сравните предложения по страхованию в одной заявке', 'Это пример новости для локальной проверки.', 'cat/insurance.png', 'image/png', 6],
      ['Пример: помощь на дороге в каталоге AVENTO', 'Это пример новости для локальной проверки.', 'cat/road-assistance.png', 'image/png', 10],
      ['Пример: как получить ваучер за выполненную услугу', 'Это пример новости для локальной проверки.', 'cat/car-wash.png', 'image/png', 15],
    ]) run('INSERT INTO news (title, body, published_on, image, image_type) VALUES (?,?,?,?,?)', title, body, date(daysAgo), file ? img(file) : null, type);
  }
  console.log('Demo data ready. Partner logins: partner1..partner6@demo.avento.local, customer: customer@demo.avento.local, password: Demo-pass-123');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  ensureBaseData();
  if (process.argv.includes('--demo')) {
    if (config.isProd) { console.error('Refusing to seed demo data in production.'); process.exit(1); }
    demo();
  }
  console.log('Seed complete.');
}
