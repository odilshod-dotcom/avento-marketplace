// AVENTO Telegram bot: a thin entry point that opens the site as a Telegram Mini App.
// Runs inside the site process with long polling (no webhook, no extra port, no dependencies).
// Only one process may poll a given bot token, so never run the same token on two machines.
import { config } from '../config.js';
import { logger } from '../lib/logger.js';

const SUPPORT_URL = 'https://t.me/aventogroup_uz';
const TEXT = {
  ru: {
    start: (n) => `Здравствуйте${n ? `, ${n}` : ''}!\n\nAVENTO: автоуслуги от независимых исполнителей в одном месте. Сравните предложения, отправьте заявку и следите за её статусом.\n\nНажмите кнопку, чтобы открыть AVENTO прямо в Telegram.`,
    help: 'Чтобы найти услугу и отправить заявку, откройте AVENTO кнопкой ниже. Для заявок и корзины нужен аккаунт AVENTO.\n\nЕсть вопрос? Напишите в поддержку.',
    open: 'Открыть AVENTO', services: 'Услуги', requests: 'Мои заявки', rewards: 'Бонусы', support: 'Поддержка', menu: 'Открыть',
    about: 'Автоуслуги от независимых исполнителей: страхование, ремонт, мойка, шины и помощь на дороге. Сравните предложения и отправьте заявку прямо в Telegram.',
    short: 'Автоуслуги от независимых исполнителей в одном месте.',
    commands: { start: 'Открыть AVENTO', help: 'Помощь и поддержка' },
  },
  uz: {
    start: (n) => `Assalomu alaykum${n ? `, ${n}` : ''}!\n\nAVENTO: mustaqil ijrochilarning avto xizmatlari bir joyda. Takliflarni solishtiring, ariza yuboring va uning holatini kuzating.\n\nAVENTO’ni Telegram ichida ochish uchun tugmani bosing.`,
    help: 'Xizmat topish va ariza yuborish uchun quyidagi tugma orqali AVENTO’ni oching. Ariza va savat uchun AVENTO akkaunti kerak.\n\nSavolingiz bormi? Qo‘llab-quvvatlash xizmatiga yozing.',
    open: 'AVENTO’ni ochish', services: 'Xizmatlar', requests: 'Arizalarim', rewards: 'Bonuslar', support: 'Yordam', menu: 'Ochish',
    about: 'Mustaqil ijrochilarning avto xizmatlari: sug‘urta, ta’mirlash, yuvish, shinalar va yo‘lda yordam. Takliflarni solishtiring va Telegram ichida ariza yuboring.',
    short: 'Mustaqil ijrochilarning avto xizmatlari bir joyda.',
    commands: { start: 'AVENTO’ni ochish', help: 'Yordam' },
  },
  en: {
    start: (n) => `Hello${n ? `, ${n}` : ''}!\n\nAVENTO brings car services from independent providers together. Compare offers, send a request and follow its status.\n\nTap the button to open AVENTO inside Telegram.`,
    help: 'To find a service and send a request, open AVENTO with the button below. Requests and the cart need an AVENTO account.\n\nHave a question? Message support.',
    open: 'Open AVENTO', services: 'Services', requests: 'My requests', rewards: 'Rewards', support: 'Support', menu: 'Open',
    about: 'Car services from independent providers: insurance, repair, car wash, tires and road assistance. Compare offers and send a request inside Telegram.',
    short: 'Car services from independent providers, in one place.',
    commands: { start: 'Open AVENTO', help: 'Help and support' },
  },
};
export const pickLang = (code) => { const c = String(code || '').slice(0, 2).toLowerCase(); return TEXT[c] ? c : 'en'; };

/** Mini App link. The route travels in ?go= because Telegram puts its own launch data in the URL hash. */
export const appUrl = (base, route = '/') => { const u = new URL('/', base); if (route !== '/') u.searchParams.set('go', route); return u.href; };

function keyboard(t, base) {
  const app = (text, route) => ({ text, web_app: { url: appUrl(base, route) } });
  return { inline_keyboard: [[app(t.open)], [app(t.services, '/browse'), app(t.requests, '/account/requests')],
    [app(t.rewards, '/rewards'), { text: t.support, url: SUPPORT_URL }]] };
}

/** Reply to one update, or null when there is nothing to answer. Mini App buttons are only allowed in private chats. */
export function replyTo(update, base) {
  const m = update.message;
  if (!m || m.chat?.type !== 'private') return null;
  const t = TEXT[pickLang(m.from?.language_code)];
  const text = /^\/help\b/.test(m.text || '') ? t.help : t.start(m.from?.first_name);
  return { chat_id: m.chat.id, text, reply_markup: keyboard(t, base) };
}

function client(token) {
  return async function call(method, body = {}, timeoutMs = 15e3) {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await res.json();
    if (json.ok) return json.result;
    throw Object.assign(new Error(json.description || `HTTP ${res.status}`), { code: json.error_code, retryAfter: json.parameters?.retry_after });
  };
}

/** Menu button, commands and profile texts. Safe to repeat on every start. */
export async function configureBot(call, base) {
  await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'AVENTO', web_app: { url: appUrl(base) } } });
  for (const [lang, t] of Object.entries(TEXT)) {
    const language_code = lang === 'en' ? '' : lang; // English doubles as the default for every other language
    await call('setMyCommands', { language_code, commands: Object.entries(t.commands).map(([command, description]) => ({ command, description })) });
    await call('setMyDescription', { language_code, description: t.about });
    await call('setMyShortDescription', { language_code, short_description: t.short });
  }
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export async function runBot({ call, base, signal, pause = sleep }) {
  let offset = 0; let connected = false; let configured = false;
  while (!signal?.aborted) {
    try {
      if (!connected) {
        const me = await call('getMe'); connected = true;
        logger.info('telegram bot connected', { username: me.username });
      }
      if (!configured) {
        configured = true; // profile texts are optional: a failure here must not stop the bot from answering
        await configureBot(call, base).catch((e) => logger.warn('telegram bot setup incomplete', { err: e.message }));
      }
      const updates = await call('getUpdates', { offset, timeout: 30, allowed_updates: ['message'] }, 45e3);
      for (const u of updates) {
        offset = u.update_id + 1;
        const reply = replyTo(u, base);
        if (reply) await call('sendMessage', reply).catch((e) => logger.warn('telegram reply failed', { err: e.message }));
      }
    } catch (e) {
      if (e.code === 401 || e.code === 404) { logger.error('telegram bot stopped: the token was rejected', { err: e.message }); return; }
      logger.warn('telegram bot error, retrying', { err: e.message, code: e.code });
      await pause((e.retryAfter || 5) * 1e3);
    }
  }
}

/** Start the bot when it is configured; the site works the same without it. */
export function startBot() {
  if (!config.telegramToken) return;
  if (!/^https:\/\//.test(config.publicUrl)) { logger.warn('telegram bot not started: PUBLIC_URL must be an https:// address'); return; }
  runBot({ call: client(config.telegramToken), base: config.publicUrl }).catch((e) => logger.error('telegram bot crashed', { err: e.message }));
}
