/* Aplica o tema salvo antes de a página aparecer (evita o "piscar"). Padrão: claro, independente do sistema. */
(function () {
  var tema = 'claro';
  try {
    if (localStorage.getItem('sitrac.tema') === 'escuro') tema = 'escuro';
  } catch (e) {}
  var raiz = document.documentElement;
  raiz.setAttribute('data-tema', tema);
  var cor = tema === 'escuro' ? '#0d1a19' : '#ffffff';
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', cor);
  var esquema = document.querySelector('meta[name="color-scheme"]');
  if (esquema) esquema.setAttribute('content', tema === 'escuro' ? 'dark' : 'light');
})();
