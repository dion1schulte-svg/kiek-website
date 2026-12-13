// Warteliste: schreibt die E-Mail in die Supabase-Tabelle "waitlist".
// Der Publishable Key ist öffentlich gedacht. Lesen kann die Tabelle niemand von außen (RLS).
(function () {
  var URL = 'https://lhexfnsxlrrvmmkjqlkp.supabase.co/rest/v1/waitlist';
  var KEY = 'sb_publishable_FY2FYE_2rSFjROXIgXpE1g_n1nKNtmO';
  var MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function msgFor(form) {
    var el = form.nextElementSibling;
    while (el && !el.classList.contains('waitlist-msg')) el = el.nextElementSibling;
    return el;
  }
  function show(el, text, ok) {
    if (!el) return;
    el.textContent = text;
    el.className = 'waitlist-msg ' + (ok ? 'ok' : 'err');
  }

  document.querySelectorAll('form[data-waitlist]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = msgFor(form);
      var input = form.querySelector('input[type=email]');
      var btn = form.querySelector('button');
      var email = (input.value || '').trim().toLowerCase();
      if (form.querySelector('.hp').value) return; // Bot-Falle
      if (!MAIL.test(email) || email.length > 254) {
        show(msg, 'Bitte gib eine gültige E-Mail-Adresse ein.', false);
        input.focus();
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Einen Moment …';
      fetch(URL, {
        method: 'POST',
        headers: { apikey: KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ email: email, source: form.getAttribute('data-source') || 'web' }),
      })
        .then(function (r) {
          // 409 = schon eingetragen: für die Person dasselbe Ergebnis
          if (r.ok || r.status === 409) {
            form.hidden = true;
            show(msg, 'Du bist drauf! Wir melden uns, sobald die Beta startet.', true);
          } else {
            throw new Error('HTTP ' + r.status);
          }
        })
        .catch(function () {
          btn.disabled = false;
          btn.textContent = 'Auf die Warteliste';
          show(msg, 'Das hat leider nicht geklappt. Versuch es gleich nochmal.', false);
        });
    });
  });
})();
