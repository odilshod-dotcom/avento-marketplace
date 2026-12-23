// Writes PLACEHOLDER icons to web/glass/icons/. Replace any file with your own artwork using the same name.
// Spec: 24x24 viewBox, single colour, stroke 1.75 (or filled shapes), round caps. The app tints them with CSS (mask),
// so the colour inside the SVG does not matter - only the shape/alpha does.
import { mkdirSync, writeFileSync } from 'node:fs';

const ICONS = {
  // navigation tabs
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
  services: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13"/><path d="M12 8c-1-4-6-4-5-1 .6 1.600 5 1 5 1zM12 8c1-4 6-4 5-1-.6 1.600-5 1-5 1z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  store: '<path d="M4 9l1.500-5h13L20 9"/><path d="M4 9a2.500 2.500 0 005 0 2.500 2.500 0 005 0 2.500 2.500 0 005 0"/><path d="M5 12v8h14v-8"/>',
  logo: '<path d="M4 20L12 4l8 16M8 14h8"/>',
  // general actions
  search: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4-2v-4z"/>',
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  'external-link': '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  // details
  heart: '<path d="M12 20s-8-5-8-11a4.500 4.500 0 018-2.500A4.500 4.500 0 0120 9c0 6-8 11-8 11z"/>',
  'heart-filled': '<path fill="currentColor" d="M12 20s-8-5-8-11a4.500 4.500 0 018-2.500A4.500 4.500 0 0120 9c0 6-8 11-8 11z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  phone: '<path d="M5 4h4l2 5-2.500 1.500a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>',
  pin: '<path d="M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.500"/>',
  ticket: '<path d="M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4z"/><path d="M14 7v10" stroke-dasharray="2 2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.500v.01"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
  // application statuses
  'status-submitted': '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
  'status-accepted': '<circle cx="12" cy="12" r="9"/><path d="M8 12.500l3 3 5-6"/>',
  'status-completed': '<path d="M12 3l2.400 2 3.100-.3.800 3 2.700 1.600-1.100 2.900 1.100 2.900-2.700 1.600-.8 3-3.100-.3L12 21l-2.400-2-3.100.3-.8-3-2.700-1.600L4 11.800 2.900 8.900l2.700-1.600.8-3 3.100.3z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
  'status-rejected': '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  'status-cancelled': '<circle cx="12" cy="12" r="9"/><path d="M5.600 5.600l12.800 12.800"/>',
  // categories (file name = cat-<category slug>)
  'cat-insurance': '<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  'cat-vehicle-check-up': '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM9 14l2 2 4-4"/>',
  'cat-car-repair': '<path d="M14 7a4 4 0 105 5l-9.500 9.500a2.100 2.100 0 01-3-3z"/>',
  'cat-car-wash': '<path d="M12 3s6 6.500 6 11a6 6 0 01-12 0c0-4.500 6-11 6-11z"/>',
  'cat-tire-services': '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>',
  'cat-road-assistance': '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M5.600 5.600l3.500 3.500M14.900 14.900l3.500 3.500M18.400 5.600l-3.500 3.500M9.100 14.900l-3.500 3.500"/>',
  'cat-car-detailing': '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/><path d="M19 3v4M17 5h4"/>',
  'cat-default': '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.500" cy="8.500" r="1"/>',
};

mkdirSync('web/glass/icons', { recursive: true });
for (const [name, body] of Object.entries(ICONS)) {
  writeFileSync(`web/glass/icons/${name}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`);
}
console.log(`${Object.keys(ICONS).length} icons written`);
