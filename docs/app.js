'use strict';

const strings = window.GROUND_ZERO_STRINGS || {
  city: 'Ташкент',
  photoTypes: ['Ивент-зона', 'Рабочее пространство', 'Переговорная'],
  required: 'Пожалуйста, заполните это поле.',
  invalidPhone: 'Укажите номер телефона с кодом города или страны.',
  sending: 'Отправляем…',
  success: 'Спасибо! Заявка принята. Команда GroundZero свяжется с вами по указанному телефону.',
  failure: 'Подтверждение не получено. Попробуйте ещё раз или позвоните по номеру +998 90 955 99 69.',
  submit: 'Оставить заявку',
};

// Last tagged visit in this tab. Never combine fields from different campaigns.
function campaignParams() {
  const key = 'ground-zero-teams:utm:v1';
  const read = query => {
    const source = new URLSearchParams(query);
    const result = new URLSearchParams();
    for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const value = source.get(name)?.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
      if (value) result.set(name, Array.from(value).slice(0, 100).join(''));
    }
    return result;
  };
  const params = read(location.search);
  try {
    if (!params.toString()) return read(sessionStorage.getItem(key) || '');
    sessionStorage.setItem(key, params.toString());
  } catch { /* The language link also carries the tags when storage is blocked. */ }
  return params;
}
const campaign = campaignParams();

function setupGallery() {
  const gallery = document.querySelector('.gallery');
  const slides = Array.from(gallery.querySelectorAll('.slide'));
  const locations = ['Kitob Olami', 'Minor', 'Sharq'];
  const caption = gallery.querySelector('.gallery-caption');
  const shotName = gallery.querySelector('#shot-name');
  const shotType = gallery.querySelector('#shot-type');
  const shotIndex = gallery.querySelector('#shot-index');
  let active = 0;
  let wanted = 0;

  async function change(direction) {
    wanted = (wanted + direction + slides.length) % slides.length;
    const target = wanted;
    const img = slides[target].querySelector('img');
    if (img.dataset.src && !img.hasAttribute('src')) img.src = img.dataset.src;
    try {
      await img.decode();
    } catch {
      if (wanted === target) wanted = active;
      return;
    }
    if (target !== wanted || target === active) return;
    const outgoing = slides[active];
    const incoming = slides[target];
    playMotion(incoming, [{ clipPath: direction > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 520);
    playMotion(outgoing, [{ opacity: 1 }, { opacity: .75 }], 500);
    incoming.style.zIndex = '1';
    outgoing.style.zIndex = '0';
    slides[active].classList.remove('current');
    slides[active].setAttribute('aria-hidden', 'true');
    slides[target].classList.add('current');
    slides[target].removeAttribute('aria-hidden');
    active = target;
    shotName.textContent = locations[active];
    shotType.textContent = strings.city + ' / ' + strings.photoTypes[active];
    shotIndex.textContent = String(active + 1).padStart(2, '0');
    [caption.firstElementChild, shotName, shotIndex].forEach((node, index) => {
      for (const animation of node.getAnimations?.() ?? []) animation.cancel();
      playMotion(node, [{ opacity: .35, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 365, index * 45);
    });
  }

  gallery.querySelector('.gallery-controls').hidden = false;
  gallery.querySelector('#prev').addEventListener('click', () => change(-1));
  gallery.querySelector('#next').addEventListener('click', () => change(1));
  gallery.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    change(event.key === 'ArrowLeft' ? -1 : 1);
  });
}

function setupIntake() {
  const form = document.querySelector('#lead-form');
  const fields = document.querySelector('#lead-fields');
  const button = form.querySelector('button[type="submit"]');
  const status = document.querySelector('#form-status');
  const endpoint = window.GROUND_ZERO_LEADS_URL;
  const enabled = Boolean(endpoint && /^https:\/\//.test(endpoint));
  let previousBody = '';
  let requestId;
  let sending = false;
  let finished = false;

  button.disabled = !enabled;
  document.querySelector('#intake-notice').hidden = enabled;
  fields.disabled = !enabled;
  document.querySelector('#request-description').hidden = !enabled;

  form.addEventListener('input', (event) => {
    event.target.setCustomValidity('');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!enabled || sending || finished) return;
    const values = new URLSearchParams(new FormData(form));
    for (const key of ['fullName', 'phone', 'company']) values.set(key, values.get(key).trim());
    for (const key of ['fullName', 'company']) {
      if (!values.get(key)) form.elements[key].setCustomValidity(strings.required);
    }
    const phone = values.get('phone');
    if (!/^\+?[\d().\s-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, ''))) {
      form.elements.phone.setCustomValidity(strings.invalidPhone);
    }
    if (!form.reportValidity()) return;

    values.set('area', String(Number(values.get('area'))));
    values.set('language', document.documentElement.lang);
    for (const [key, value] of campaign) values.set(key, value);
    const body = values.toString();
    if (body !== previousBody) {
      requestId = crypto.randomUUID();
      previousBody = body;
    }
    values.set('requestId', requestId);
    const submissionDialog = form.closest('dialog');
    sending = true;
    fields.disabled = true;
    button.disabled = true;
    button.textContent = strings.sending;
    status.textContent = '';
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', body: values, credentials: 'omit', signal: controller.signal,
      });
      if (!response.ok) throw new Error('HTTP');
      const result = await response.json();
      if (result.ok !== true || result.requestId !== requestId) throw new Error('Unconfirmed');
      finished = true;
      form.reset();
      fields.hidden = true;
      button.hidden = true;
      form.dataset.state = 'success';
      status.textContent = strings.success;
      playMotion(status, [{ opacity: .55, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 360);
      if (!submissionDialog || submissionDialog.open) status.focus({ preventScroll: true });
      if (typeof window.fbq === 'function') {
        window.fbq('track', submissionDialog ? 'Contact' : 'Lead');
      }
    } catch {
      if (!finished) status.textContent = strings.failure;
    } finally {
      window.clearTimeout(timeout);
      sending = false;
      if (!finished) {
        fields.disabled = false;
        button.disabled = false;
        button.textContent = strings.submit;
      }
    }
  });
}

function setupLeadDialog() {
  const trigger = document.querySelector('[data-open-lead]');
  const dialog = document.querySelector('#lead-dialog');
  const form = document.querySelector('#lead-form');
  const inlineSlot = document.querySelector('#inline-lead');
  const dialogSlot = document.querySelector('#dialog-lead');
  const title = document.querySelector('#lead-dialog-title');
  if (typeof dialog.showModal !== 'function' || form.querySelector('fieldset').disabled) return;

  trigger.setAttribute('role', 'button');
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', dialog.id);
  trigger.setAttribute('aria-expanded', 'false');
  trigger.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (dialog.open || !inlineSlot.contains(form)) return;
    inlineSlot.style.minHeight = form.offsetHeight + 'px';
    dialogSlot.append(form);
    dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    title.focus({ preventScroll: true });
  });
  trigger.addEventListener('keydown', (event) => {
    if (event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) trigger.click();
  });

  dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
  let pressedBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    if (pressedBackdrop && event.target === dialog) dialog.close();
    pressedBackdrop = false;
  });
  dialog.addEventListener('close', () => {
    inlineSlot.append(form);
    inlineSlot.style.minHeight = '';
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus({ preventScroll: true });
  });
}

const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

function playMotion(node, frames, duration, delay = 0) {
  if (motionPreference.matches || !node.animate) return;
  node.animate(frames, { duration, delay, easing: 'cubic-bezier(.22,.72,.22,1)', fill: 'backwards' });
}

function setupNavigation() {
  const header = document.querySelector('.site-header');
  const nav = document.querySelector('#primary-nav');
  const toggle = header.querySelector('.menu-toggle');
  const links = Array.from(nav.querySelectorAll('a'));
  const sections = links.map(link => document.querySelector(link.hash));
  const progress = header.querySelector('.reading-progress');
  const otherLanguage = header.querySelector('.languages a:not([aria-current])');
  const languageUrl = new URL(otherLanguage.href);
  languageUrl.search = campaign.toString();
  const mobile = window.matchMedia('(max-width: 760px)');
  function close() {
    header.classList.remove('menu-open');
    toggle.setAttribute('aria-expanded', 'false');
  }
  function syncMenu() {
    toggle.hidden = !mobile.matches;
    header.classList.toggle('mobile-menu', mobile.matches);
    close();
  }
  toggle.addEventListener('click', () => {
    const open = header.classList.toggle('menu-open');
    toggle.setAttribute('aria-expanded', String(open));
    if (open) links[0].focus({ preventScroll: true });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && header.classList.contains('menu-open')) {
      close();
      toggle.focus();
    }
  });
  document.addEventListener('click', event => {
    if (!header.contains(event.target)) close();
  });
  nav.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || !mobile.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    close();
    const heading = document.getElementById(link.hash.slice(1))?.querySelector('h2');
    if (heading) {
      heading.tabIndex = -1;
      window.requestAnimationFrame(() => heading.focus({ preventScroll: true }));
    }
  });
  mobile.addEventListener('change', syncMenu);
  syncMenu();

  let queued = false;
  function paint() {
    queued = false;
    const extent = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = extent > 0 ? Math.min(1, Math.max(0, window.scrollY / extent)) : 0;
    progress.style.transform = 'scaleX(' + ratio + ')';
    const marker = Math.max(header.offsetHeight + 6, window.innerHeight * .38);
    const active = ratio >= .995
      ? sections[sections.length - 1]
      : sections.filter(section => section.getBoundingClientRect().top <= marker).pop();
    languageUrl.hash = active ? active.id : '';
    otherLanguage.href = languageUrl.href;
    links.forEach(link => {
      if (active && link.hash === '#' + active.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }
  function schedulePaint() {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(paint);
  }
  window.addEventListener('scroll', schedulePaint, { passive: true });
  window.addEventListener('resize', schedulePaint);
  paint();
}

function setupReveals() {
  if (!('IntersectionObserver' in window)) return;
  const nodes = document.querySelectorAll('.benefits > .eyebrow,.locations .eyebrow,.section-heading,.amenities li,.location-grid article,.request-copy,#inline-lead');
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      const siblings = Array.from(target.parentElement.children);
      const inRow = window.innerWidth > 650 && target.matches('.amenities li,.location-grid article');
      const delay = inRow ? siblings.indexOf(target) * 58 : 0;
      playMotion(target, [{ opacity: .55, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 540, delay);
      const photo = target.querySelector('.location-photo img');
      if (photo) {
        playMotion(photo.parentElement, [{ clipPath: 'inset(7% 0 0)' }, { clipPath: 'inset(0)' }], 650, delay);
        playMotion(photo, [{ transform: 'scale(1.045)' }, { transform: 'none' }], 820, delay);
      }
      observer.unobserve(target);
    }
  }, { threshold: .09 });
  nodes.forEach(node => observer.observe(node));
}

setupGallery();
setupIntake();
setupLeadDialog();
setupNavigation();
setupReveals();
