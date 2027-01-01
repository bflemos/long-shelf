/** Language choice and copy buttons. `words` comes from words.js. */
{
  const pick = (x) => Object.keys(words).find((l) => l.slice(0, 2) === String(x || '').slice(0, 2).toLowerCase());
  let saved;
  try { saved = localStorage.getItem('site-language'); } catch { /* storage is blocked */ }
  let lang = pick(new URLSearchParams(location.search).get('lang')) || pick(saved) || navigator.languages.map(pick).find(Boolean) || 'en';

  // The English text is the one in the page.
  const all = document.querySelectorAll('[data-t]');
  for (const el of all) words.en[el.dataset.t] = el.innerHTML;
  words.en.docTitle = document.title;

  const image = (id, src, width, height, alt) => {
    const i = new Image(width, height);
    i.alt = alt;
    i.src = src;
    document.getElementById(id).replaceChildren(i);
  };
  const select = document.getElementById('language');
  const show = () => {
    const w = words[lang];
    document.documentElement.lang = lang;
    document.title = w.docTitle;
    for (const el of all) el.innerHTML = w[el.dataset.t];
    image('shot', `site/shelf-${lang}.webp`, 1904, 1190, w.shotAlt);
    image('copies', `site/copies-${lang}.webp`, 784, 500, w.copiesAlt);
    select.value = lang;
    select.setAttribute('aria-label', w.language);
  };
  select.hidden = false;
  select.onchange = () => {
    lang = select.value;
    try { localStorage.setItem('site-language', lang); } catch { /* storage is blocked */ }
    show();
  };

  for (const button of document.querySelectorAll('.cmd button')) {
    button.hidden = false;
    button.onclick = async () => {
      const code = button.previousElementSibling;
      let result = 'copied';
      try { await navigator.clipboard.writeText(code.textContent); } catch { getSelection().selectAllChildren(code); result = 'copyByHand'; }
      button.textContent = words[lang][result];
      setTimeout(() => { button.textContent = words[lang].copy; }, 2000);
    };
  }
  show();
}
